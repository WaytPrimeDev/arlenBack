import { KittenModel } from "../db/model/cats/KittenModel";
import { ParentModel } from "../db/model/cats/ParentModel";
import { FamilyModel } from "../db/model/family/FamilyModel";
import { BreedModel } from "../db/model/filters/BreedModel";
import { ColorModel } from "../db/model/filters/ColorModel";
import {
  deleteMultipleFromCloudinary,
} from "../utils/uploadToCloudinary";
import { removeTempFiles, uploadImages } from "../utils/images";
import { buildUniqueBreedSlug } from "../utils/slug";
import createHttpError from "http-errors";
import { Model } from "mongoose";
import {
  CreateBreedInput,
  CreateColorInput,
  UpdateBreedInput,
  UpdateColorInput,
} from "../validation/filterSchemas";

// Названия правим по одному ключу: присланное поле меняем, остальные не трогаем.
// Возвращает true, если что-то действительно поменялось.
const NAME_KEYS = ["nameUa", "nameEn", "nameLang3", "nameLang4"] as const;

const applyNameFields = (
  doc: { set: (path: string, value: unknown) => void },
  data: UpdateBreedInput | UpdateColorInput,
) => {
  let changed = false;
  for (const key of NAME_KEYS) {
    const value = data[key];
    if (value !== undefined) {
      doc.set(key, value);
      changed = true;
    }
  }
  return changed;
};


// В регулярке название ищем как есть: скобки и дефисы в подписях вроде
// "n03 (Seal Bicolour)" иначе стали бы синтаксисом шаблона
const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Дубль в справочнике — молчаливая порча данных: два "Ragdoll" с разными id
 * растаскивают котят по двум породам, а в фильтре видны две одинаковые строки.
 * Сравниваем без учёта регистра и по обоим обязательным языкам.
 */
const assertNameFree = async (
  model: Model<any>,
  data: { nameUa?: string | null; nameEn?: string | null },
  label: string,
  excludeId?: string,
) => {
  const names = [data.nameUa, data.nameEn].filter(
    (name): name is string => typeof name === "string" && name.trim() !== "",
  );
  if (names.length === 0) return;

  const patterns = names.map(
    (name) => new RegExp(`^${escapeRegExp(name.trim())}$`, "i"),
  );
  const filter: Record<string, unknown> = {
    $or: patterns.flatMap((pattern) => [
      { nameUa: pattern },
      { nameEn: pattern },
    ]),
  };
  if (excludeId) filter._id = { $ne: excludeId };

  if (await model.findOne(filter).select("_id").lean()) {
    throw createHttpError(409, `${label} с таким названием уже есть`);
  }
};

export const getColorService = async () => {
  const color = await ColorModel.find();
  return color;
};

export const createColorService = async (data: CreateColorInput) => {
  await assertNameFree(ColorModel, data, "Цвет");

  const color = await ColorModel.create(data);
  return color;
};

/**
 * Правка цвета. Котят и родителей трогать не нужно: у них лежит только id,
 * поэтому исправленное название само появится во всех выдачах.
 */
export const updateColorService = async (
  id: string,
  data: UpdateColorInput,
) => {
  const color = await ColorModel.findById(id);
  if (!color) {
    throw createHttpError(404, "Color not found");
  }

  if (!applyNameFields(color, data)) {
    throw createHttpError(400, "Нет полей для обновления");
  }
  await assertNameFree(ColorModel, data, "Цвет", id);

  await color.save();
  return color;
};

export const deleteColorService = async (id: string) => {
  const color = await ColorModel.findById(id);

  if (!color) {
    throw createHttpError(404, "Color not found");
  }

  // Цвет хранится у котят и родителей как _id, поэтому ищем по нему
  const [kittenWithColor, parentWithColor] = await Promise.all([
    KittenModel.exists({ color: color._id }),
    ParentModel.exists({ color: color._id }),
  ]);

  if (kittenWithColor || parentWithColor) {
    throw createHttpError(
      409,
      "Cannot delete color: there are cats associated with it",
    );
  }
  await ColorModel.findByIdAndDelete(id);
  return;
};

export const getBreedService = async () => {
  const breed = await BreedModel.find();
  return breed;
};

/**
 * Порода создаётся вместе с обязательным фото: у каждой породы свой роут на
 * фронте, и обложка — часть этого роута, без неё страница пустая.
 * Порядок side effects: загрузка в Cloudinary -> запись в БД, при падении
 * записи загруженное фото удаляется, чтобы не оставлять сироту в хранилище.
 */
export const createBreedService = async (
  data: CreateBreedInput,
  photo: Express.Multer.File,
) => {
  // Проверяем до загрузки: незачем гонять файл в Cloudinary, если название занято
  await assertNameFree(BreedModel, data, "Порода");

  let uploaded;
  try {
    [uploaded] = await uploadImages([photo], "cats/breeds");
  } finally {
    await removeTempFiles([photo]);
  }

  const image = {
    full: uploaded.full,
    thumbnail: uploaded.thumbnail,
    mobile: uploaded.mobile,
  };

  // Слаг: прислали свой — нормализуем его, нет — собираем из английского названия
  const slug = await buildUniqueBreedSlug(data.slug ?? data.nameEn);

  try {
    const breed = await BreedModel.create({ ...data, slug, image });
    return breed;
  } catch (error) {
    console.error("Database save failed, rolling back upload", error);
    await deleteMultipleFromCloudinary([image.full]);
    throw error;
  }
};

/**
 * Правка породы: названия и, если прислали файл, замена фото.
 * Старое фото удаляем только после успешной записи в БД, новое — наоборот,
 * откатываем, если запись не прошла: в Cloudinary не должно остаться ни сирот,
 * ни битой ссылки у породы.
 */
export const updateBreedService = async (
  id: string,
  data: UpdateBreedInput,
  photo?: Express.Multer.File,
) => {
  const breed = await BreedModel.findById(id);
  if (!breed) {
    if (photo) await removeTempFiles([photo]);
    throw createHttpError(404, "Breed not found");
  }

  await assertNameFree(BreedModel, data, "Порода", id);

  const previousFull = breed.image?.full ?? null;
  let uploadedFull: string | null = null;

  if (photo) {
    let uploaded;
    try {
      [uploaded] = await uploadImages([photo], "cats/breeds");
    } finally {
      await removeTempFiles([photo]);
    }

    uploadedFull = uploaded.full;
    breed.set("image", {
      full: uploaded.full,
      thumbnail: uploaded.thumbnail,
      mobile: uploaded.mobile,
    });
  }

  const namesChanged = applyNameFields(breed, data);

  // Слаг меняем только по явной просьбе: он уже в ссылках и в закладках,
  // переименование породы само по себе не должно его ломать.
  let slugChanged = false;
  if (data.slug !== undefined) {
    breed.set("slug", await buildUniqueBreedSlug(data.slug, id));
    slugChanged = true;
  } else if (!breed.slug) {
    // Порода создана до появления слага — достраиваем, иначе save() не пройдёт
    breed.set("slug", await buildUniqueBreedSlug(breed.nameEn, id));
  }

  if (!namesChanged && !slugChanged && !photo) {
    throw createHttpError(400, "Нет полей для обновления");
  }

  try {
    await breed.save();
  } catch (error) {
    if (uploadedFull) {
      await deleteMultipleFromCloudinary([uploadedFull]);
    }
    throw error;
  }

  // Фото заменили — прежнее больше никому не нужно
  if (uploadedFull && previousFull && previousFull !== uploadedFull) {
    await deleteMultipleFromCloudinary([previousFull]);
  }

  return breed;
};

export const deleteBreedService = async (id: string) => {
  const breed = await BreedModel.findById(id);

  if (!breed) {
    throw createHttpError(404, "Breed not found");
  }

  // Порода хранится как _id у котят, родителей и семей
  const [hasKittens, hasParents, hasFamilies] = await Promise.all([
    KittenModel.exists({ breed: breed._id }),
    ParentModel.exists({ breed: breed._id }),
    FamilyModel.exists({ breed: breed._id }),
  ]);

  if (hasKittens || hasParents || hasFamilies) {
    throw createHttpError(
      409,
      "Cannot delete breed: there are cats or families associated with it",
    );
  }

  await BreedModel.findByIdAndDelete(id);

  // Фото породы больше никому не нужно — убираем из Cloudinary
  if (breed.image?.full) {
    await deleteMultipleFromCloudinary([breed.image.full]);
  }
  return;
};
