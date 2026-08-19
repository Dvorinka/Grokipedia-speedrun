import { getAuthToken, ensureAuthUser } from "./auth";

const API_BASE = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8080";

export type SearchResult = {
  id: string;
  title: string;
  url: string;
  snippet?: string;
};

export type ArticleLink = {
  id: string;
  title: string;
  url: string;
};

export type Article = {
  id: string;
  title: string;
  description: string;
  url: string;
  links: ArticleLink[];
  content?: string;
  summary?: string;
  categories?: string[];
  last_updated?: string;
};

export type ArticleStatus = {
	slug: string;
	playable: boolean;
	dead_end: boolean;
};

export async function searchArticles(query: string): Promise<SearchResult[]> {
  const res = await fetch(`${API_BASE}/api/v1/search?q=${encodeURIComponent(query)}`);
  if (!res.ok) {
    throw new Error("search request failed");
  }
  return res.json();
}

export async function getArticleStatuses(slugs: string[]): Promise<ArticleStatus[]> {
	if (!slugs || slugs.length === 0) {
		return [];
	}

	const unique = Array.from(new Set(slugs.map(s => s.trim()).filter(Boolean)));
	if (unique.length === 0) {
		return [];
	}

	const param = unique.map(encodeURIComponent).join(",");
	const res = await fetch(`${API_BASE}/api/v1/articles/status?slugs=${param}`);
	if (!res.ok) {
		throw new Error("article status request failed");
	}
	return res.json();
}

export async function getLeaderboard(): Promise<RankedEntry[]> {
	const res = await fetch(`${API_BASE}/api/v1/ranked/leaderboard`);
	if (!res.ok) {
		throw new Error("failed to load leaderboard");
	}
	return res.json();
}

export async function getDailyChallenge(): Promise<DailyChallenge> {
	const res = await fetch(`${API_BASE}/api/v1/daily`);
	if (!res.ok) {
		throw new Error("daily challenge request failed");
	}
	return res.json();
}

export async function startDailyGame(params: { displayName?: string }): Promise<GameState> {
	const token = getAuthToken();
	const headers: HeadersInit = {
		"Content-Type": "application/json"
	};
	if (token) {
		(headers as Record<string, string>).Authorization = `Bearer ${token}`;
	}
	const res = await fetch(`${API_BASE}/api/v1/games/daily`, {
		method: "POST",
		headers,
		body: JSON.stringify({
			display_name: params.displayName
		})
	});
	if (!res.ok) {
		throw new Error("start daily game failed");
	}
	return res.json();
}

export async function getLobbyGame(id: number): Promise<LobbyGameInfo> {
  const res = await fetch(`${API_BASE}/api/v1/lobbies/${id}/game`);

  if (res.status === 404) {
    throw new Error("lobby game not found");
  }

  if (!res.ok) {
    throw new Error("failed to load lobby game");
  }

  return res.json();
}

export async function getMyGameHistory(): Promise<UserGameSummary[]> {
  const token = getAuthToken();
  if (!token) {
    throw new Error("not authenticated");
  }

  const res = await fetch(`${API_BASE}/api/v1/games/history`, {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });

  if (res.status === 401) {
    throw new Error("unauthorized");
  }

  if (!res.ok) {
    throw new Error("failed to load history");
  }

  return res.json();
}

export async function getArticle(slug: string): Promise<Article> {
  const res = await fetch(`${API_BASE}/api/v1/articles/${encodeURIComponent(slug)}`);
  if (!res.ok) {
    throw new Error("article request failed");
  }
  return res.json();
}

export type GamePlayerState = {
  id: number;
  display_name?: string;
  current_article_slug: string;
  clicks: number;
  finished: boolean;
  finish_time_ms: number;
};

export type GamePathStep = {
  step_index: number;
  article_slug: string;
  visited_at: string;
};

export type GameState = {
  id: number;
  lobby_id: number;
  start_article_slug: string;
  target_article_slug: string;
  status: string;
  started_at: string;
  ended_at?: string;
  player: GamePlayerState;
  path: GamePathStep[];
};

export type DailyChallenge = {
  date: string;
  start_slug: string;
  target_slug: string;
};

export type UserStats = {
  total_runs: number;
  finished_runs: number;
  best_time_ms: number;
  total_clicks: number;
};

export type UserGameSummary = {
  game_id: number;
  start_article_slug: string;
  target_article_slug: string;
  started_at: string;
  ended_at?: string;
  clicks: number;
  finished: boolean;
  finish_time_ms: number;
};

export type RankedEntry = {
	user_id: number;
	username: string;
	rating: number;
};

export type LobbySummary = {
  id: number;
  code: string;
  is_private: boolean;
  status: string;
  mode: string;
  created_at: string;
  member_count: number;
};

export type LobbyMember = {
  user_id: number;
  username: string;
  role: string;
  ready: boolean;
  joined_at: string;
};

export type LobbyDetail = {
  id: number;
  code: string;
  is_private: boolean;
  status: string;
  mode: string;
  created_at: string;
  members: LobbyMember[];
};

export type LobbyGameInfo = {
  game_id: number;
  start_article_slug: string;
  target_article_slug: string;
  status: string;
};

export async function createSoloGame(params: {
  startSlug: string;
  targetSlug: string;
  displayName?: string;
}): Promise<GameState> {
  const token = getAuthToken();
  const headers: HeadersInit = {
    "Content-Type": "application/json"
  };
  if (token) {
    (headers as Record<string, string>).Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}/api/v1/games/solo`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      start_slug: params.startSlug,
      target_slug: params.targetSlug,
      display_name: params.displayName
    })
  });
  if (!res.ok) {
    throw new Error("create solo game failed");
  }
  return res.json();
}

export async function getGame(id: number): Promise<GameState> {
  const token = getAuthToken();
  const headers: HeadersInit = {};
  if (token) {
    (headers as Record<string, string>).Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}/api/v1/games/${id}`, { headers });
  if (!res.ok) {
    throw new Error("get game failed");
  }
  return res.json();
}

export async function moveGame(id: number, nextSlug: string): Promise<GameState> {
  const token = getAuthToken();
  const headers: HeadersInit = {
    "Content-Type": "application/json"
  };
  if (token) {
    (headers as Record<string, string>).Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}/api/v1/games/${id}/move`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      next_slug: nextSlug
    })
  });
  if (!res.ok) {
    throw new Error("move failed");
  }
  return res.json();
}

export async function finishGame(id: number): Promise<GameState> {
  const token = getAuthToken();
  const headers: HeadersInit = {};
  if (token) {
    (headers as Record<string, string>).Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}/api/v1/games/${id}/finish`, {
    method: "POST",
    headers
  });
  if (!res.ok) {
    throw new Error("finish failed");
  }
  return res.json();
}

export async function getMyStats(): Promise<UserStats> {
  const token = getAuthToken();
  if (!token) {
    throw new Error("not authenticated");
  }

  const res = await fetch(`${API_BASE}/api/v1/users/me/stats`, {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });

  if (res.status === 401) {
    throw new Error("unauthorized");
  }

  if (!res.ok) {
    throw new Error("failed to load stats");
  }

  return res.json();
}

export async function createLobby(params: { isPrivate?: boolean; mode?: string }): Promise<LobbyDetail> {
  let token = getAuthToken();
  if (!token) {
    await ensureAuthUser();
    token = getAuthToken();
  }

  if (!token) {
    throw new Error("not authenticated");
  }

  const res = await fetch(`${API_BASE}/api/v1/lobbies`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      is_private: !!params.isPrivate,
      mode: params.mode ?? "time"
    })
  });

  if (!res.ok) {
    throw new Error("failed to create lobby");
  }

  return res.json();
}

export async function listLobbies(): Promise<LobbySummary[]> {
  const res = await fetch(`${API_BASE}/api/v1/lobbies`);

  if (!res.ok) {
    throw new Error("failed to list lobbies");
  }

  return res.json();
}

export async function getLobby(id: number): Promise<LobbyDetail> {
  const res = await fetch(`${API_BASE}/api/v1/lobbies/${id}`);

  if (res.status === 404) {
    throw new Error("lobby not found");
  }

  if (!res.ok) {
    throw new Error("failed to load lobby");
  }

  return res.json();
}

async function lobbyPost(id: number, action: "join" | "leave" | "ready" | "unready" | "start"): Promise<void> {
  let token = getAuthToken();
  if (!token) {
    await ensureAuthUser();
    token = getAuthToken();
  }

  if (!token) {
    throw new Error("not authenticated");
  }

  const res = await fetch(`${API_BASE}/api/v1/lobbies/${id}/${action}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`
    }
  });

  if (!res.ok) {
    throw new Error(`failed to ${action} lobby`);
  }
}

export async function joinLobby(id: number): Promise<void> {
  return lobbyPost(id, "join");
}

export async function leaveLobby(id: number): Promise<void> {
  return lobbyPost(id, "leave");
}

export async function readyLobby(id: number): Promise<void> {
  return lobbyPost(id, "ready");
}

export async function unreadyLobby(id: number): Promise<void> {
  return lobbyPost(id, "unready");
}

export async function startLobby(id: number): Promise<void> {
  return lobbyPost(id, "start");
}

export async function enqueueRanked(): Promise<void> {
	const token = getAuthToken();
	if (!token) {
		throw new Error("not authenticated");
	}

	const res = await fetch(`${API_BASE}/api/v1/ranked/enqueue`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`
		}
	});

	if (res.status === 401) {
		throw new Error("unauthorized");
	}

	if (!res.ok) {
		throw new Error("failed to join ranked queue");
	}
}

export async function dequeueRanked(): Promise<void> {
	const token = getAuthToken();
	if (!token) {
		throw new Error("not authenticated");
	}

	const res = await fetch(`${API_BASE}/api/v1/ranked/dequeue`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`
		}
	});

	if (res.status === 401) {
		throw new Error("unauthorized");
	}

	if (!res.ok) {
		throw new Error("failed to leave ranked queue");
	}
}
