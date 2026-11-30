import { useCallback, useEffect, useRef, useState } from "react";
import { voiceAction, getVoiceEvents } from "@workspace/api-client-react";

interface Active { room: string; channel: string }
interface Peer {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  candidates: RTCIceCandidateInit[];
  videoSender: RTCRtpSender;
}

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
  const current = useRef<Active | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const screenStream = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, Peer>());
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const stopPoll = useRef<(() => void) | null>(null);
  const generation = useRef(0);

  const removeRemoteScreen = useCallback((name: string) => {
    setRemoteScreens(items => items.filter(item => item.username !== name));
  }, []);

  const stopScreenShare = useCallback(async () => {
    const sharing = screenStream.current;
    if (!sharing) return;
    screenStream.current = null;
    setLocalScreen(null);
    sharing.getTracks().forEach(track => { track.onended = null; track.stop(); });
    await Promise.all([...peers.current.values()].map(peer => peer.videoSender.replaceTrack(null).catch(() => undefined)));
  }, []);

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
      await Promise.all([...peers.current.values()].map(peer => peer.videoSender.replaceTrack(track)));
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      setError(name === "NotAllowedError"
        ? "Screen sharing was canceled or permission was denied."
        : e instanceof Error ? e.message : "Could not start screen sharing.");
    }
  }, [stopScreenShare]);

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
    setActive(null); setParticipants([]); setConnecting(false); setLocalScreen(null); setRemoteScreens([]);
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

  const join = useCallback(async (room: string, channel: string) => {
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
      setActive(selection); setParticipants([username]); setConnecting(false);
      let after = 0;
      let cancelled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let heartbeat = Date.now();
      let failures = 0;
      stopPoll.current = () => { cancelled = true; clearTimeout(timer); };

      const signal = async (to: string, kind: "offer" | "answer" | "ice", payload: Record<string, unknown>) => {
        if (cancelled) return;
        await voiceAction({ ...selection, kind, to, payload });
      };
      const makePeer = (name: string): Peer => {
        const existing = peers.current.get(name);
        if (existing) return existing;
        const pc = new RTCPeerConnection({ iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] });
        const audio = document.createElement("audio");
        audio.autoplay = true; audio.muted = deafenedRef.current;
        document.body.appendChild(audio);
        for (const track of audioStream.getAudioTracks()) pc.addTrack(track, audioStream);
        const videoSender = pc.addTransceiver("video", { direction: "sendrecv" }).sender;
        const peer = { pc, audio, candidates: [] as RTCIceCandidateInit[], videoSender };
        peers.current.set(name, peer);
        const existingScreen = screenStream.current?.getVideoTracks()[0];
        if (existingScreen) void videoSender.replaceTrack(existingScreen);
        pc.onicecandidate = ({ candidate }) => {
          if (candidate) void signal(name, "ice", candidate.toJSON() as Record<string, unknown>).catch(() => {
            if (!cancelled) setError("A voice signal failed. If audio does not connect, rejoin the channel.");
          });
        };
        pc.ontrack = ({ streams, track }) => {
          if (track.kind === "audio") {
            audio.srcObject = streams[0] || new MediaStream([track]);
            void audio.play().catch(() => setError("Audio playback was blocked. Click the channel and rejoin to enable sound."));
            return;
          }
          if (track.kind === "video") {
            const remoteStream = streams.find(item => item.getVideoTracks().some(video => video.id === track.id)) || new MediaStream([track]);
            const show = () => setRemoteScreens(items => [
              ...items.filter(item => item.username !== name),
              { username: name, stream: remoteStream },
            ]);
            const hide = () => removeRemoteScreen(name);
            track.addEventListener("unmute", show);
            track.addEventListener("mute", hide);
            track.addEventListener("ended", hide);
            if (!track.muted) show();
          }
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === "failed") {
            setError(`Audio with ${name} could not connect. Some networks require a TURN relay, which is not configured yet.`);
          }
        };
        return peer;
      };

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
          for (const [name, peer] of peers.current) if (!state.participants.includes(name)) {
            peer.pc.close(); peer.audio.pause(); peer.audio.srcObject = null; peer.audio.remove(); peers.current.delete(name); removeRemoteScreen(name);
          }
          // Only one side initiates, preventing colliding offers during simultaneous joins.
          for (const name of state.participants) {
            if (name === username || peers.current.has(name) || username > name) continue;
            const peer = makePeer(name);
            const offer = await peer.pc.createOffer();
            await peer.pc.setLocalDescription(offer);
            await signal(name, "offer", { type: offer.type, sdp: offer.sdp });
          }
          for (const event of state.events) {
            after = Math.max(after, event.id);
            if (!state.participants.includes(event.from) || event.from === username) continue;
            const peer = makePeer(event.from);
            if (event.kind === "ice") {
              const candidate = event.payload as RTCIceCandidateInit;
              if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(candidate);
              else peer.candidates.push(candidate);
            } else if (event.kind === "offer") {
              await peer.pc.setRemoteDescription(event.payload as unknown as RTCSessionDescriptionInit);
              for (const candidate of peer.candidates.splice(0)) await peer.pc.addIceCandidate(candidate);
              const answer = await peer.pc.createAnswer();
              await peer.pc.setLocalDescription(answer);
              await signal(event.from, "answer", { type: answer.type, sdp: answer.sdp });
            } else if (event.kind === "answer" && peer.pc.signalingState === "have-local-offer") {
              await peer.pc.setRemoteDescription(event.payload as unknown as RTCSessionDescriptionInit);
              for (const candidate of peer.candidates.splice(0)) await peer.pc.addIceCandidate(candidate);
            }
          }
          failures = 0;
        } catch (e) {
          if (cancelled) return;
          const status = (e as { status?: number }).status;
          if (++failures >= 3 || status === 401 || status === 404 || status === 409) {
            closeMedia();
            setError("Voice disconnected. Check your connection and rejoin the channel.");
            return;
          }
        }
        if (!cancelled) timer = setTimeout(() => void poll(), 1200);
      };
      void poll();
    } catch (e) {
      if (generation.current !== run) return;
      closeMedia();
      if (joined) void voiceAction({ ...selection, kind: "leave" }).catch(() => {});
      const message = e instanceof DOMException && e.name === "NotAllowedError"
        ? "Microphone permission was denied. Allow microphone access and rejoin."
        : (e as { data?: { error?: string } }).data?.error || (e instanceof Error ? e.message : "Could not join voice.");
      setError(message);
    }
  }, [username, closeMedia, leave, removeRemoteScreen]);

  const toggleMute = useCallback(() => {
    mutedRef.current = !mutedRef.current;
    setMuted(mutedRef.current);
    stream.current?.getAudioTracks().forEach(t => { t.enabled = !mutedRef.current && !deafenedRef.current; });
  }, []);
  const toggleDeafen = useCallback(() => {
    deafenedRef.current = !deafenedRef.current;
    setDeafened(deafenedRef.current);
    peers.current.forEach(p => { p.audio.muted = deafenedRef.current; });
    stream.current?.getAudioTracks().forEach(t => { t.enabled = !mutedRef.current && !deafenedRef.current; });
  }, []);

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
    localScreen, remoteScreens, startScreenShare, stopScreenShare,
  };
}
