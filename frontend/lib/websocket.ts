import { getAuthToken } from "./auth";
import type { LobbyDetail } from "./api";

const HTTP_BASE = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8080";

function httpToWs(url: string): string {
  if (url.startsWith("https://")) return "wss://" + url.slice("https://".length);
  if (url.startsWith("http://")) return "ws://" + url.slice("http://".length);
  return url;
}

const WS_BASE = process.env.NEXT_PUBLIC_BACKEND_WS_URL ?? httpToWs(HTTP_BASE);

export type WsGamePlayer = {
  player_id: number;
  user_id?: string;
  display_name?: string;
  current_article_slug: string;
  clicks: number;
  finished: boolean;
  finish_time_ms: number;
};

export type LobbyWsMessage = {
  type: string;
  lobby?: LobbyDetail;
  lobby_id?: number;
  game_id?: number;
  start_at?: string;
  start_article_slug?: string;
  target_article_slug?: string;
  players?: WsGamePlayer[];
};

export function createLobbySocket(lobbyId: number): WebSocket {
  const token = getAuthToken();
  const url = new URL(`/ws/lobbies/${lobbyId}`, WS_BASE);
  if (token) {
    url.searchParams.set("token", token);
  }
  return new WebSocket(url.toString());
}
