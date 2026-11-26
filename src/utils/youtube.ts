import createHttpError from "http-errors";

/**
 * Видео котёнка храним как id ролика, а не как ссылку: ссылка приезжает в пяти
 * форматах (watch?v=, youtu.be/, /shorts/, /embed/, /live/), тащит за собой
 * &list= и таймкоды и может указывать на чужой домен — в iframe такое не
 * подставить. Из id мы сами собираем плеер, превью и ссылку.
 */
export const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/** Любая ссылка YouTube либо сам id → id ролика. Мусор → null. */
export const parseYoutubeId = (input: string): string | null => {
  const raw = input.trim();
  if (!raw) return null;
  if (YOUTUBE_ID.test(raw)) return raw;

  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^www\./, "");

    const id =
      host === "youtu.be"
        ? url.pathname.slice(1)
        : host === "youtube.com" ||
            host === "m.youtube.com" ||
            host === "music.youtube.com" ||
            host === "youtube-nocookie.com"
          ? (url.searchParams.get("v") ??
            url.pathname.match(/\/(?:embed|shorts|live|v)\/([^/?#]+)/)?.[1] ??
            "")
          : "";

    return YOUTUBE_ID.test(id) ? id : null;
  } catch {
    return null;
  }
};

/**
 * Значение из формы админки: пусто/"null" — отвязать видео (null),
 * ссылка или id — сохранить id, всё остальное — 400.
 */
export const normalizeVideoIdInput = (input: unknown): string | null => {
  if (input === undefined || input === null) return null;

  const raw = String(input).trim();
  if (!raw || raw === "null") return null;

  const id = parseYoutubeId(raw);
  if (!id) {
    throw createHttpError(400, "videoId: некорректная ссылка на YouTube");
  }
  return id;
};

export const youtubeEmbedUrl = (id: string) =>
  `https://www.youtube-nocookie.com/embed/${id}?rel=0`;

export const youtubeWatchUrl = (id: string) =>
  `https://www.youtube.com/watch?v=${id}`;

/** Превью отдаёт сам YouTube — без API и без нашего трафика. */
export const youtubeThumb = (id: string) =>
  `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
