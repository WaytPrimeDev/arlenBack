import slugify from "slugify";
import createHttpError from "http-errors";
import { Model } from "mongoose";

import { BreedModel } from "../db/model/filters/BreedModel";
import { KittenModel } from "../db/model/cats/KittenModel";
import { ParentModel } from "../db/model/cats/ParentModel";

/**
 * Слаг — человекочитаемый адрес записи для URL клиента
 * (/breeds/british-shorthair, /kittens/arlen-fluffy-luna).
 * Первичным ключом остаётся _id: в связях лежит он, поэтому переименование
 * и смена слага ничего не ломают. Слаг — лишь второй способ найти ту же запись.
 */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// strict выкидывает всё, кроме [a-z0-9-]; locale "uk" даёт нормальную
// транслитерацию, если слаг делают из украинского названия
export const makeSlug = (text: string) =>
  slugify(text, { lower: true, strict: true, trim: true, locale: "uk" });

/**
 * Приводит слаг к каноничному виду и проверяет, что он вообще получился.
 * Название из одних символов, которые транслитерация выбрасывает, даёт пустую
 * строку — это ошибка клиента, а не повод записать пустой слаг.
 */
export const normalizeSlug = (raw: string) => {
  const slug = makeSlug(raw);
  if (!slug) {
    throw createHttpError(
      400,
      `Не удалось собрать слаг из "${raw}": укажите slug латиницей`,
    );
  }
  return slug;
};

/**
 * Делает слаг уникальным внутри коллекции: при совпадении дописывает -2, -3
 * и так далее. Подбор плюс unique-индекс: индекс страхует от гонки двух
 * запросов, а подбор нужен, чтобы вторая запись с похожим именем создалась,
 * а не упала с 500. Двух котят с одинаковой кличкой хватает, чтобы это стало
 * обычным делом.
 */
export const buildUniqueSlug = async (
  model: Model<any>,
  raw: string,
  excludeId?: string,
): Promise<string> => {
  const base = normalizeSlug(raw);

  for (let suffix = 1; suffix < 100; suffix += 1) {
    const candidate = suffix === 1 ? base : `${base}-${suffix}`;
    const filter: Record<string, unknown> = { slug: candidate };
    if (excludeId) {
      filter._id = { $ne: excludeId };
    }

    if (!(await model.exists(filter))) {
      return candidate;
    }
  }

  throw createHttpError(409, `Слишком много записей со слагом "${base}"`);
};

export const buildUniqueBreedSlug = (raw: string, excludeId?: string) =>
  buildUniqueSlug(BreedModel, raw, excludeId);

export const buildUniqueKittenSlug = (raw: string, excludeId?: string) =>
  buildUniqueSlug(KittenModel, raw, excludeId);

export const buildUniqueParentSlug = (raw: string, excludeId?: string) =>
  buildUniqueSlug(ParentModel, raw, excludeId);
