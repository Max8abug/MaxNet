import { useCallback, useEffect, useRef, useState } from "react";
import { voiceAction, getVoiceEvents } from "@workspace/api-client-react";

interface Active { room: string; channel: string }
interface Peer {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  /** Marks the signals of one attempt, so late ones from an earlier attempt are ignored. */
  call: string;
  candidates: RTCIceCandidateInit[];
  /** Null until the connection has agreed to carry a screen. */
  videoSender: RTCRtpSender | null;
  /** Says whether a screen is being shared. The video track alone does not tell. */
  notes: RTCDataChannel;
}
const MAX_RETRIES = 3;
/** How loud someone has to be to count as talking, and how long that lasts after they stop. */
const LOUD = 0.018, LINGER = 450;

/**
 * Small-group audio mesh. Signaling is membership-checked server-side; microphone
 * audio flows peer-to-peer. No public TURN credentials are embedded in the app.
 */
export function useVoice(username: string | undefined) {
  const [active, setActive] = useState<Active | null>(null);
  const [participants, setParticipants] = useState<string[]>([]);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [localScreen, setLocalScreen] = useState<MediaStream | null>(null);
  const [remoteScreens, setRemoteScreens] = useState<{ username: string; stream: MediaStream }[]>([]);
  const [speaking, setSpeaking] = useState<string[]>([]);
  const [silenced, setSilenced] = useState<string[]>([]);
  const [since, setSince] = useState<number | null>(null);
  const volumes = useRef(new Map<string, number>());
  const current = useRef<Active | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const screenStream = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, Peer>());
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const stopPoll = useRef<(() => void) | null>(null);
  const generation = useRef(0);

  const tellScreen = useCallback((peer: Peer) => {
    if (peer.notes.readyState === "open") peer.notes.send(screenStream.current ? "screen on" : "screen off");
  }, []);

  const tellMicrophone = useCallback((peer: Peer) => {
    if (peer.notes.readyState === "open") peer.notes.send(mutedRef.current || deafenedRef.current ? "mic off" : "mic on");
  }, []);

  const removeRemoteScreen = useCallback((name: string) => {
    setRemoteScreens(items => items.filter(item => item.username !== name));
  }, []);

  const stopScreenShare = useCallback(async () => {
    const sharing = screenStream.current;
    if (!sharing) return;
    screenStream.current = null;
    setLocalScreen(null);
    sharing.getTracks().forEach(track => { track.onended = null; track.stop(); });
    await Promise.all([...peers.current.values()].map(peer => {
      tellScreen(peer);
      return peer.videoSender?.replaceTrack(null).catch(() => undefined);
    }));
  }, [tellScreen]);

  const startScreenShare = useCallback(async () => {
    if (!current.current) { setError("Join a voice channel before sharing your screen."); return; }
    if (!navigator.mediaDevices?.getDisplayMedia) { setError("Screen sharing is not available in this browser."); return; }
    if (screenStream.current) return;
    setError(null);
    try {
      const sharing = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = sharing.getVideoTracks()[0];
      if (!track) { sharing.getTracks().forEach(item => item.stop()); throw new Error("No screen video track was selected."); }
      if (!current.current) { sharing.getTracks().forEach(item => item.stop()); return; }
      screenStream.current = sharing;
      setLocalScreen(sharing);
      track.onended = () => { void stopScreenShare(); };
      await Promise.all([...peers.current.values()].map(peer => { tellScreen(peer); return peer.videoSender?.replaceTrack(track); }));
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      setError(name === "NotAllowedError"
        ? "Screen sharing was canceled or permission was denied."
        : e instanceof Error ? e.message : "Could not start screen sharing.");
    }
  }, [stopScreenShare, tellScreen]);

  const closeMedia = useCallback(() => {
    stopPoll.current?.();
    stopPoll.current = null;
    for (const peer of peers.current.values()) {
      peer.pc.close(); peer.audio.pause(); peer.audio.srcObject = null; peer.audio.remove();
    }
    peers.current.clear();
    stream.current?.getTracks().forEach(t => t.stop());
    stream.current = null;
    screenStream.current?.getTracks().forEach(t => { t.onended = null; t.stop(); });
    screenStream.current = null;
    current.current = null;
    setActive(null); setParticipants([]); setSilenced([]); setSince(null); setConnecting(false); setLocalScreen(null); setRemoteScreens([]);
  }, []);

  const leave = useCallback(async () => {
    generation.current++;
    const previous = current.current;
    closeMedia();
    setError(null);
    if (previous) {
      try { await voiceAction({ ...previous, kind: "leave" }); }
      catch { /* Media is already stopped. Server expires presence after 35 seconds. */ }
    }
  }, [closeMedia]);

  const join = useCallback(async (room: string, channel: string): Promise<boolean | void> => {
    await leave();
    if (!username) { setError("Sign in before joining voice."); return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      setError("Voice needs microphone support and a secure HTTPS connection."); return;
    }
    const run = ++generation.current;
    const selection = { room, channel };
    let joined = false;
    setConnecting(true); setError(null);
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      if (generation.current !== run) { audioStream.getTracks().forEach(t => t.stop()); return; }
      stream.current = audioStream;
      audioStream.getAudioTracks().forEach(t => { t.enabled = !mutedRef.current && !deafenedRef.current; });
      await voiceAction({ ...selection, kind: "join" });
      joined = true;
      if (generation.current !== run) { audioStream.getTracks().forEach(t => t.stop()); await voiceAction({ ...selection, kind: "leave" }); return; }
      current.current = selection;
      setActive(selection); setParticipants([username]); setSince(Date.now()); setConnecting(false);
      let after = 0;
      let cancelled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let heartbeat = Date.now();
      let failures = 0;
      stopPoll.current = () => { cancelled = true; clearTimeout(timer); };

      let sending: Promise<unknown> = Promise.resolve();
      const signal = async (to: string, kind: "offer" | "answer" | "ice", payload: Record<string, unknown>) => {
        // One at a time, so an offer always arrives before the details that follow it.
        const sent = sending.then(async () => { if (!cancelled) await voiceAction({ ...selection, kind, to, payload }); });
        sending = sent.catch(() => undefined);
        await sent;
      };
      const dropPeer = (name: string) => {
        const peer = peers.current.get(name);
        if (!peer) return;
        peers.current.delete(name);
        peer.pc.close(); peer.audio.pause(); peer.audio.srcObject = null; peer.audio.remove();
        removeRemoteScreen(name);
        setSilenced(names => names.filter(one => one !== name));
      };
      const retries = new Map<string, number>();
      // Only one side of each pair makes offers, preventing colliding offers
      // during simultaneous joins. The other side asks for one with a hello.
      const makesOffer = (name: string) => username < name;
      const hello = (name: string) => signal(name, "offer", { type: "hello" }).catch(() => undefined);

      const makePeer = (name: string, call: string): Peer => {
        dropPeer(name);
        const pc = new RTCPeerConnection({ iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] });
        const audio = document.createElement("audio");
        audio.autoplay = true; audio.muted = deafenedRef.current; audio.volume = volumes.current.get(name) ?? 1;
        document.body.appendChild(audio);
        for (const track of audioStream.getAudioTracks()) pc.addTrack(track, audioStream);
        const notes = pc.createDataChannel("notes", { negotiated: true, id: 0 });
        const peer: Peer = { pc, audio, call, candidates: [], videoSender: null, notes };
        const isCurrent = () => peers.current.get(name) === peer;
        peers.current.set(name, peer);
        let screen: MediaStream | null = null, sharing = false;
        const showScreen = () => {
          if (!isCurrent()) return;
          if (!sharing || !screen) { removeRemoteScreen(name); return; }
          const shown = { username: name, stream: screen };
          setRemoteScreens(items => [...items.filter(item => item.username !== name), shown]);
        };
        notes.onopen = () => { tellMicrophone(peer); tellScreen(peer); };
        notes.onmessage = ({ data }) => {
          if (data === "mic on" || data === "mic off") {
            if (isCurrent()) setSilenced(names => [...names.filter(one => one !== name), ...(data === "mic off" ? [name] : [])]);
            return;
          }
          sharing = data === "screen on"; showScreen();
        };
        pc.onicecandidate = ({ candidate }) => {
          if (candidate) void signal(name, "ice", { ...candidate.toJSON(), call }).catch(() => undefined);
        };
        pc.ontrack = ({ streams, track }) => {
          if (track.kind === "audio") {
            audio.srcObject = streams[0] || new MediaStream([track]);
            void audio.play().catch(() => setError("Audio playback was blocked. Click the channel and rejoin to enable sound."));
          } else {
            screen = new MediaStream([track]);
            showScreen();
          }
        };
        pc.onconnectionstatechange = () => {
          if (cancelled || !isCurrent()) return;
          if (pc.connectionState === "connected") { retries.delete(name); setError(null); }
          if (pc.connectionState !== "failed") return;
          const tried = retries.get(name) ?? 0;
          retries.set(name, tried + 1);
          if (tried >= MAX_RETRIES) {
            setError(`Audio with ${name} could not connect. One of your networks may be blocking direct calls.`);
          } else if (makesOffer(name)) dropPeer(name); // the next poll offers again
          else void hello(name);
        };
        return peer;
      };
      /** Uses the video line both sides agreed on, and puts a running share on it. */
      const attachScreen = (peer: Peer) => {
        const video = peer.pc.getTransceivers().find(item => item.receiver.track.kind === "video");
        if (!video) return;
        video.direction = "sendrecv";
        peer.videoSender = video.sender;
        const running = screenStream.current?.getVideoTracks()[0];
        if (running) void video.sender.replaceTrack(running).catch(() => undefined);
      };
      const offerTo = async (name: string) => {
        const peer = makePeer(name, crypto.randomUUID());
        try {
          peer.pc.addTransceiver("video", { direction: "sendrecv" });
          attachScreen(peer);
          const offer = await peer.pc.createOffer();
          await peer.pc.setLocalDescription(offer);
          await signal(name, "offer", { type: offer.type, sdp: offer.sdp, call: peer.call });
        } catch { if (peers.current.get(name) === peer) dropPeer(name); } // they may have just left
      };
      const receive = async (from: string, kind: string, payload: Record<string, unknown>) => {
        if (payload.type === "hello") { if (makesOffer(from)) await offerTo(from); return; }
        const call = typeof payload.call === "string" ? payload.call : "";
        if (kind === "offer") {
          const peer = makePeer(from, call);
          await peer.pc.setRemoteDescription(payload as unknown as RTCSessionDescriptionInit);
          attachScreen(peer);
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(answer);
          await signal(from, "answer", { type: answer.type, sdp: answer.sdp, call });
          return;
        }
        const peer = peers.current.get(from);
        if (!peer || peer.call !== call) return;
        if (kind === "answer" && peer.pc.signalingState === "have-local-offer") {
          await peer.pc.setRemoteDescription(payload as unknown as RTCSessionDescriptionInit);
          for (const candidate of peer.candidates.splice(0)) await peer.pc.addIceCandidate(candidate).catch(() => undefined);
        } else if (kind === "ice") {
          if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(payload as RTCIceCandidateInit);
          else peer.candidates.push(payload as RTCIceCandidateInit);
        }
      };

      let greeted = false;
      const poll = async () => {
        if (cancelled || generation.current !== run) return;
        try {
          if (Date.now() - heartbeat > 9000) {
            await voiceAction({ ...selection, kind: "heartbeat" });
            heartbeat = Date.now();
          }
          const state = await getVoiceEvents({ ...selection, after });
          if (cancelled) return;
          setParticipants(state.participants);
          for (const name of [...peers.current.keys()]) if (!state.participants.includes(name)) { retries.delete(name); dropPeer(name); }
          // Someone already here may still hold a connection from before we rejoined.
          if (!greeted) {
            greeted = true;
            await Promise.all(state.participants.filter(name => name !== username && !makesOffer(name)).map(hello));
          }
          for (const name of state.participants) {
            if (name !== username && makesOffer(name) && !peers.current.has(name)) await offerTo(name);
          }
          for (const event of state.events) {
            after = Math.max(after, event.id);
            if (cancelled) return;
            if (!state.participants.includes(event.from) || event.from === username) continue;
            // One bad or late signal must not end the call with everyone else.
            await receive(event.from, event.kind, event.payload as Record<string, unknown>).catch(() => undefined);
          }
          failures = 0;
        } catch (e) {
          if (cancelled) return;
          const status = (e as { status?: number }).status;
          if (status === 410) { closeMedia(); return; } // the other person hung up
          if (++failures >= 3 || status === 401 || status === 404 || status === 409) {
            closeMedia();
            setError("Voice disconnected. Check your connection and rejoin the channel.");
            return;
          }
        }
        if (!cancelled) timer = setTimeout(() => void poll(), 1200);
      };
      void poll();
      return true;
    } catch (e) {
      if (generation.current !== run) return;
      closeMedia();
      if (joined) void voiceAction({ ...selection, kind: "leave" }).catch(() => {});
      const message = e instanceof DOMException && e.name === "NotAllowedError"
        ? "Microphone permission was denied. Allow microphone access and rejoin."
        : (e as { data?: { error?: string } }).data?.error || (e instanceof Error ? e.message : "Could not join voice.");
      setError(message);
    }
  }, [username, closeMedia, leave, removeRemoteScreen, tellScreen, tellMicrophone]);

  const toggleMute = useCallback(() => {
    mutedRef.current = !mutedRef.current;
    setMuted(mutedRef.current);
    stream.current?.getAudioTracks().forEach(t => { t.enabled = !mutedRef.current && !deafenedRef.current; });
    peers.current.forEach(tellMicrophone);
  }, [tellMicrophone]);
  const toggleDeafen = useCallback(() => {
    deafenedRef.current = !deafenedRef.current;
    setDeafened(deafenedRef.current);
    peers.current.forEach(p => { p.audio.muted = deafenedRef.current; tellMicrophone(p); });
    stream.current?.getAudioTracks().forEach(t => { t.enabled = !mutedRef.current && !deafenedRef.current; });
  }, [tellMicrophone]);
  const volumeOf = useCallback((name: string) => volumes.current.get(name) ?? 1, []);
  const setVolume = useCallback((name: string, volume: number) => {
    volumes.current.set(name, volume);
    const peer = peers.current.get(name);
    if (peer) peer.audio.volume = volume;
  }, []);

  // Who is talking. The others' loudness comes with their sound; only our own has to be measured.
  useEffect(() => {
    if (!active || !username || !stream.current) return undefined;
    let context: AudioContext | null = null, own: AnalyserNode | null = null;
    try {
      context = new AudioContext();
      own = context.createAnalyser();
      own.fftSize = 1024;
      context.createMediaStreamSource(stream.current).connect(own);
      void context.resume().catch(() => undefined);
    } catch { own = null; }
    const wave = new Float32Array(1024), loud = new Map<string, number>(), packets = new Map<string, { stamp: number; seen: number }>();
    const look = () => {
      const now = Date.now();
      if (own && !mutedRef.current && !deafenedRef.current) {
        own.getFloatTimeDomainData(wave);
        if (Math.sqrt(wave.reduce((sum, value) => sum + value * value, 0) / wave.length) > LOUD) loud.set(username, now);
      }
      for (const [name, peer] of peers.current) {
        const source = peer.pc.getReceivers().find(one => one.track.kind === "audio")?.getSynchronizationSources?.()[0];
        if (!source) continue;
        const last = packets.get(name);
        if (last?.stamp !== source.rtpTimestamp) packets.set(name, { stamp: source.rtpTimestamp, seen: now });
        else if (now - last.seen > 400) continue; // nothing new arrives
        if ((source.audioLevel ?? 0) > LOUD) loud.set(name, now);
      }
      const names = [...loud].filter(([, at]) => now - at < LINGER).map(([name]) => name).sort();
      setSpeaking(before => before.join("\n") === names.join("\n") ? before : names);
    };
    const timer = setInterval(look, 120);
    return () => { clearInterval(timer); setSpeaking([]); void context?.close().catch(() => undefined); };
  }, [active, username]);

  useEffect(() => {
    return () => {
      generation.current++;
      const previous = current.current;
      closeMedia();
      if (previous) void voiceAction({ ...previous, kind: "leave" }).catch(() => {});
    };
  }, [username, closeMedia]);

  useEffect(() => {
    const unload = () => {
      const previous = current.current;
      stream.current?.getTracks().forEach(t => t.stop());
      screenStream.current?.getTracks().forEach(t => { t.onended = null; t.stop(); });
      screenStream.current = null;
      if (previous) {
        void fetch(`${import.meta.env.BASE_URL}api/desktop/voice`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...previous, kind: "leave" }), keepalive: true,
        });
      }
    };
    window.addEventListener("pagehide", unload);
    return () => window.removeEventListener("pagehide", unload);
  }, []);

  return {
    active, participants, muted, deafened, connecting, error, join, leave, toggleMute, toggleDeafen,
    speaking, silenced, since, volumeOf, setVolume,
    localScreen, remoteScreens, startScreenShare, stopScreenShare,
  };
}
