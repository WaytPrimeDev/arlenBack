/**
 * Названия справочников (порода, цвет) хранятся по языкам.
 * Украинский и английский обязательны — на них сайт работает сейчас.
 * nameLang3/nameLang4 — задел под ещё два языка: пока лежит null, чтобы
 * добавление языка было правкой значения, а не миграцией схемы.
 * Имена полей нейтральные намеренно: какие это будут языки, ещё не решено.
 */
export const nameFields = {
  nameUa: { type: String, required: true, trim: true },
  nameEn: { type: String, required: true, trim: true },
  nameLang3: { type: String, default: null, trim: true },
  nameLang4: { type: String, default: null, trim: true },
} satisfies Record<string, unknown>;

/** Проекция названий для выборок и populate. */
export const NAME_SELECT = "nameUa nameEn nameLang3 nameLang4";
