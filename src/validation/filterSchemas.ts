import { z } from "zod";

const nameText = z.string().trim().min(1);

// Поля под будущие языки: можно не присылать, можно присылать null
const optionalName = z
  .union([nameText, z.literal(""), z.null()])
  .transform((value) => (value ? value : null))
  .optional();

// Слаг можно задать руками; формат тот же, что собирает бек из названия
const slugField = z
  .string()
  .trim()
  .min(1)
  .max(80);

const nameSchema = z.object({
  slug: slugField.optional(),
  nameUa: nameText,
  nameEn: nameText,
  nameLang3: optionalName,
  nameLang4: optionalName,
});

export const createBreedSchema = nameSchema;
export const createColorSchema = nameSchema;

/**
 * Обновление справочника: правим только присланные поля.
 * Отсутствие ключа — "не трогать", null или "" в полях под будущие языки —
 * "очистить". nameUa/nameEn очистить нельзя: они обязательные.
 */
const updateNameSchema = z.object({
  slug: slugField.optional(),
  nameUa: nameText.optional(),
  nameEn: nameText.optional(),
  nameLang3: optionalName,
  nameLang4: optionalName,
});

export const updateBreedSchema = updateNameSchema;
export const updateColorSchema = updateNameSchema;

export type CreateBreedInput = z.infer<typeof createBreedSchema>;
export type CreateColorInput = z.infer<typeof createColorSchema>;
export type UpdateBreedInput = z.infer<typeof updateBreedSchema>;
export type UpdateColorInput = z.infer<typeof updateColorSchema>;
