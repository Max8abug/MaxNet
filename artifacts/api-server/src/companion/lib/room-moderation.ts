export type RoomRole = "owner" | "moderator" | "member";

export function canModerateRoomMember(actor: RoomRole, target: RoomRole, actorRoomId: string | null, targetRoomId: string | null): boolean {
  return !!actorRoomId && actorRoomId === targetRoomId && (actor === "owner" || actor === "moderator") && target === "member";
}

export function canChangeRoomModerator(actor: RoomRole, target: RoomRole, actorRoomId: string | null, targetRoomId: string | null): boolean {
  return !!actorRoomId && actorRoomId === targetRoomId && actor === "owner" && target !== "owner";
}
