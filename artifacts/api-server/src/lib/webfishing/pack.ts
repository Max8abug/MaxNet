import { createHash } from "node:crypto";

/**
 * Adds multiplayer over this site to the Web Fishing port. The game's files are
 * never changed on disk and none of its code is kept here: the pack is read,
 * a script is added that takes over the game's own networking script, and two
 * menu buttons are changed.
 */
const NETWORK = "res://Scenes/Singletons/Network.gd";
const PATCH = "res://maxnet/network.gd";
const MENU = "res://Scenes/Menus/main_menu.tscn";
export const SERVER_ARGUMENT = "--maxnet-server=";
const AUTOSAVE_SECONDS = 5;
/** Seconds the game server waits with nobody connected before it closes. */
const IDLE_SECONDS = 300;

const SCRIPT = `extends "${NETWORK}c"

var _alone = 0.0
var _saved = ""

func _ready():
	set_process(false)
	for argument in OS.get_cmdline_args():
		if argument.begins_with("${SERVER_ARGUMENT}"):
			_host(int(argument.trim_prefix("${SERVER_ARGUMENT}")))
			return
	var timer = Timer.new()
	timer.wait_time = ${AUTOSAVE_SECONDS}.0
	timer.autostart = true
	timer.connect("timeout", self, "_autosave")
	add_child(timer)

# The game saves a catch, but not a purchase until the shop is closed, nor
# settings. A browser tab can go at any time.
func _autosave():
	var now = var2str(UserSave.player_data)
	if now == _saved:
		return
	UserSave._save_data()
	_saved = var2str(UserSave.player_data)

func _host(port):
	server = true
	Globals.server = true
	Globals._update_audio()
	network = WebSocketServer.new()
	network.bind_ip = "127.0.0.1"
	if network.listen(port, PoolStringArray(), true) != OK:
		get_tree().quit()
		return
	get_tree().set_network_peer(network)
	network.connect("peer_connected", self, "_server_player_connected")
	network.connect("peer_disconnected", self, "_server_player_disconnected")
	_enter_world(true)
	set_process(true)

func _process(delta):
	_alone = _alone + delta if get_tree().get_network_connected_peers().empty() else 0.0
	if _alone > ${IDLE_SECONDS}.0:
		get_tree().quit()

func _connect_to_server(_ip, _port):
	var attempt = WebSocketClient.new()
	network = attempt
	connection_state = 0
	client_players = {}
	gamechat["Global"] = "(Global Chat Begins)"
	gamechat["Local"] = "(Local Chat Begins)"
	var url = JavaScript.eval("'ws' + location.origin.slice(4) + '/ported-games/web-fishing/multiplayer'", true)
	if attempt.connect_to_url(url, PoolStringArray(), true) != OK:
		yield(get_tree(), "idle_frame")
		_connected_fail()
		return
	get_tree().set_network_peer(attempt)
	yield(get_tree().create_timer(30.0), "timeout")
	if network == attempt and attempt.get_connection_status() == NetworkedMultiplayerPeer.CONNECTION_CONNECTING:
		attempt.disconnect_from_host()
		_connected_fail()

# A WebSocket that drops is reported as one that failed to connect.
func _connected_fail():
	if connection_state == 1:
		_server_disconnected()
	else:
		._connected_fail()

func _server_disconnected():
	if playing_offline:
		return
	_exit_server()
	SceneTransition._change_scene("${MENU}")

func _exit_server():
	var left = network
	network = null
	connection_state = 0
	# Players stop sending before the connection goes.
	playing_offline = true
	if left:
		yield(get_tree(), "idle_frame")
		left.disconnect_from_host()
`;

const EDITS: [file: string, find: string, replace: string][] = [
  [`${NETWORK}.remap`, `"${NETWORK}c"`, `"${PATCH}"`],
  [MENU, 'text = "Play Offical Server"', 'text = "Multiplayer"'],
  // There is one server, so no address to type in.
  [MENU, 'text = "Play Custom Server"', 'visible = false\ntext = "Play Custom Server"'],
];
export const PATCH_VERSION = createHash("sha256").update(SCRIPT).update(JSON.stringify(EDITS)).digest("hex").slice(0, 12);

const HEADER = 84; // magic, four version numbers and sixteen reserved ones
export function readPack(pack: Buffer): Map<string, Buffer> {
  if (pack.toString("latin1", 0, 4) !== "GDPC" || pack.readUInt32LE(4) !== 1) throw new Error("Not a Godot 3 game pack");
  const files = new Map<string, Buffer>();
  let at = HEADER + 4;
  for (let left = pack.readUInt32LE(HEADER); left > 0; left--) {
    const length = pack.readUInt32LE(at);
    const name = pack.toString("utf8", at + 4, at + 4 + length).replace(/\0+$/, "");
    at += 4 + length;
    const start = Number(pack.readBigUInt64LE(at)), size = Number(pack.readBigUInt64LE(at + 8));
    if (start + size > pack.length) throw new Error("The game pack is cut short");
    files.set(name, pack.subarray(start, start + size));
    at += 32; // where, how long, checksum
  }
  return files;
}

export function patchPack(pack: Buffer): Buffer {
  const files = readPack(pack);
  for (const [file, find, replace] of EDITS) {
    const text = files.get(file)?.toString("utf8");
    if (!text?.includes(find)) throw new Error(`This version of Web Fishing is not the one the multiplayer patch is for (${file})`);
    files.set(file, Buffer.from(text.replace(find, () => replace)));
  }
  files.set(PATCH, Buffer.from(SCRIPT));

  const names = [...files].map(([name, data]) => {
    const text = Buffer.from(name);
    return { data, name: Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4)]) };
  });
  const aligned = (value: number) => Math.ceil(value / 16) * 16;
  let offset = aligned(names.reduce((sum, file) => sum + 4 + file.name.length + 32, HEADER + 4));
  const count = Buffer.alloc(4);
  count.writeUInt32LE(names.length);
  const directory = [pack.subarray(0, HEADER), count], contents: Buffer[] = [];
  for (const { name, data } of names) {
    const length = Buffer.alloc(4), place = Buffer.alloc(16);
    length.writeUInt32LE(name.length);
    place.writeBigUInt64LE(BigInt(offset), 0);
    place.writeBigUInt64LE(BigInt(data.length), 8);
    directory.push(length, name, place, createHash("md5").update(data).digest());
    contents.push(data, Buffer.alloc(aligned(data.length) - data.length));
    offset += aligned(data.length);
  }
  const head = Buffer.concat(directory);
  return Buffer.concat([head, Buffer.alloc(aligned(head.length) - head.length), ...contents]);
}
