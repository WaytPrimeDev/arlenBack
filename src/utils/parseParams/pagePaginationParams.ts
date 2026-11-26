// Верхняя граница страницы: без неё ?perPage=1000000 вытаскивает всю
// коллекцию одним запросом (и память инстанса вместе с ней)
export const MAX_PER_PAGE = 100;

const DEFAULT_PAGE = 1;
const DEFAULT_PER_PAGE = 10;

/**
 * Номер страницы и размер — всегда целые и строго положительные.
 * page=0 раньше проходил проверку (< 0) и давал отрицательный $skip,
 * а perPage=0 — $limit: 0; и то и другое Mongo отвергает ошибкой, то есть
 * любой список падал 500-й от одного query-параметра.
 */
const toPositiveInt = (raw: string, defaultValue: number): number => {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return defaultValue;

  const value = Math.floor(parsed);
  return value < 1 ? defaultValue : value;
};

export const parsePaginationParams = (page: string, perPage: string) => ({
  page: toPositiveInt(page, DEFAULT_PAGE),
  perPage: Math.min(toPositiveInt(perPage, DEFAULT_PER_PAGE), MAX_PER_PAGE),
});
