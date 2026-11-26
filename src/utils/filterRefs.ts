import createHttpError from "http-errors";
import { isValidObjectId, Model } from "mongoose";

import { BreedModel } from "../db/model/filters/BreedModel";
import { ColorModel } from "../db/model/filters/ColorModel";
import { NAME_SELECT } from "../db/model/filters/nameFields";

/**
 * Порода и цвет хранятся у котёнка/родителя/семьи только как _id из
 * справочников, а имя подставляется на чтении. Поэтому перед записью и поиском
 * проверяем, что id валиден и такая запись действительно есть, —
 * иначе в базу попадёт ссылка в никуда, а фильтр молча вернёт пустой список.
 */
const assertRefExists = async (
  id: string,
  label: string,
  exists: (id: string) => Promise<boolean>,
) => {
  if (!isValidObjectId(id)) {
    throw createHttpError(400, `${label}: некорректный id "${id}"`);
  }
  if (!(await exists(id))) {
    throw createHttpError(400, `${label} с id "${id}" не существует`);
  }
};

export const assertBreedExists = (id: string) =>
  assertRefExists(id, "Порода", async (value) =>
    Boolean(await BreedModel.exists({ _id: value })),
  );

export const assertColorExists = (id: string) =>
  assertRefExists(id, "Цвет", async (value) =>
    Boolean(await ColorModel.exists({ _id: value })),
  );

/** Проверяет только те ссылки, которые реально пришли в запросе. */
export const assertFilterRefs = async (refs: {
  breed?: unknown;
  color?: unknown;
}) => {
  const checks: Promise<void>[] = [];
  if (refs.breed !== undefined && refs.breed !== null) {
    checks.push(assertBreedExists(String(refs.breed)));
  }
  if (refs.color !== undefined && refs.color !== null) {
    checks.push(assertColorExists(String(refs.color)));
  }
  await Promise.all(checks);
};

/**
 * Порода в публичных фильтрах принимается и как _id, и как слаг:
 * в URL клиента лежит слаг, а в документах котят — id, поэтому одно
 * переводим в другое здесь, а не на фронте.
 */
export const resolveBreedId = async (value: string): Promise<string> => {
  if (isValidObjectId(value)) {
    await assertBreedExists(value);
    return value;
  }

  const breed = await BreedModel.findOne({ slug: value.trim().toLowerCase() })
    .select("_id")
    .lean();

  if (!breed) {
    throw createHttpError(400, `Порода "${value}" не найдена`);
  }
  return breed._id.toString();
};

/**
 * Подстановка справочников на чтении.
 * В базе лежит только id, а наружу отдаём объект с name — так опечатка
 * правится одной записью в справочнике, а фронту не нужно джойнить
 * два списка руками. Коллекции справочников крошечные, поэтому это дешёво.
 */
export const FILTER_POPULATE = [
  { path: "breed", select: `${NAME_SELECT} slug image` },
  { path: "color", select: NAME_SELECT },
];

export const BREED_POPULATE = FILTER_POPULATE[0];

/** Те же подстановки для aggregate-пайплайнов. */
const lookupStages = (
  field: "breed" | "color",
  from: string,
  projection: Record<string, 1>,
) => [
  {
    $lookup: {
      from,
      localField: field,
      foreignField: "_id",
      as: field,
      pipeline: [{ $project: projection }],
    },
  },
  // Справочник удалили из-под записи — отдаём null, а не теряем котёнка
  {
    $unwind: {
      path: "$" + field,
      preserveNullAndEmptyArrays: true,
    },
  },
];

// Для aggregate проекция задаётся объектом — собираем её из того же списка полей
const nameProjection = Object.fromEntries(
  NAME_SELECT.split(" ").map((field) => [field, 1 as const]),
);

export const filterLookupStages = [
  ...lookupStages("breed", "breeds", {
    ...nameProjection,
    slug: 1,
    image: 1,
  }),
  ...lookupStages("color", "colors", nameProjection),
];

/**
 * Подстановка справочников в обход populate — для списков, которые не должны
 * падать из-за одной битой записи.
 *
 * Наследие времён до справочников: в части записей в поле породы/цвета лежит
 * не ObjectId, а подпись — "n03 (Seal Bicolour)", "Ragdoll", "BLH". populate
 * пытается сделать из такой строки id и роняет CastError'ом ВЕСЬ запрос
 * ("Cast to ObjectId failed ... at path _id for model Color"), а не одну
 * запись — админка не получает ни одной семьи. Здесь нечитаемое значение
 * превращается в null, как и ссылка на удалённую запись справочника: такой
 * null фронт уже умеет показывать.
 */
const REF_SOURCES: Record<
  "breed" | "color",
  { model: Model<any>; select: string }
> = {
  breed: { model: BreedModel, select: `${NAME_SELECT} slug image` },
  color: { model: ColorModel, select: NAME_SELECT },
};

export const attachRefs = async (
  holders: (Record<string, any> | null | undefined)[],
  field: keyof typeof REF_SOURCES,
) => {
  // Записи, где поля нет вовсе, не трогаем: иначе у семьи появился бы color: null
  const targets = holders.filter(
    (holder): holder is Record<string, any> =>
      Boolean(holder) && field in holder!,
  );
  if (targets.length === 0) return;

  const { model, select } = REF_SOURCES[field];

  const ids = [
    ...new Set(
      targets
        .map((holder) => holder[field])
        .filter((value) => value && isValidObjectId(value))
        .map(String),
    ),
  ];

  const docs = ids.length
    ? await model
        .find({ _id: { $in: ids } })
        .select(select)
        .lean()
    : [];

  const byId = new Map<string, any>(
    docs.map((doc: any) => [String(doc._id), doc]),
  );

  for (const holder of targets) {
    const value = holder[field];
    // Уже подставленный объект (populate выше) перезатирать нечем
    if (value && typeof value === "object" && !isValidObjectId(value)) continue;
    holder[field] = byId.get(String(value)) ?? null;
  }
};
