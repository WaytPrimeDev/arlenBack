import { FamilyModel } from "../db/model/family/FamilyModel";
import { KittenModel } from "../db/model/cats/KittenModel";

/**
 * Единое правило видимости для клиента: наружу попадает только то, за чем
 * стоит существующая семья.
 *
 * - котёнок — если у него заполнен familyId и такая семья есть в базе;
 * - родитель — если есть хотя бы одна существующая семья в его familyId;
 * - порода и цвет — если есть хотя бы один видимый по этому правилу котёнок.
 *
 * Проверок две части, и обе обязательны: заполненного familyId мало, семью
 * могли удалить из-под записи. Такая ссылка в никуда выкидывает котёнка из
 * каталога, значит и по прямому адресу его отдавать нельзя — иначе клиент
 * видит страницу, которой нет ни в одном списке.
 *
 * Правило живёт здесь одним куском намеренно: разъехавшись по выборкам, оно
 * первым же изменением начнёт показывать в одном месте то, что скрыто в другом.
 */

/** Условие для find/match по котятам. */
export const KITTEN_HAS_FAMILY = {
  familyId: { $ne: null, $exists: true },
} as const;

/**
 * Присоединение семьи для aggregate. preserveNullAndEmptyArrays: false —
 * это намеренный inner join: нет семьи, нет и котёнка.
 */
export const familyJoinStages = [
  {
    $lookup: {
      from: "families",
      localField: "familyId",
      foreignField: "_id",
      as: "familyData",
      pipeline: [{ $project: { _id: 1 } }],
    },
  },
  { $unwind: { path: "$familyData", preserveNullAndEmptyArrays: false } },
];

/** Семья из ссылки котёнка действительно существует. */
export const hasExistingFamily = async (familyId: unknown) => {
  if (!familyId) {
    return false;
  }
  return Boolean(await FamilyModel.exists({ _id: familyId as never }));
};

/** У родителя familyId — массив; достаточно одной живой семьи. */
export const hasAnyExistingFamily = async (familyIds: unknown) => {
  const ids = Array.isArray(familyIds) ? familyIds.filter(Boolean) : [];
  if (ids.length === 0) {
    return false;
  }
  return Boolean(await FamilyModel.exists({ _id: { $in: ids as never[] } }));
};

/**
 * Есть ли у породы хоть один видимый котёнок. Нужен ответ да/нет, поэтому
 * $limit 1 — считать все совпадения незачем.
 */
export const breedHasVisibleKitten = async (breedId: unknown) => {
  const rows = await KittenModel.aggregate([
    { $match: { ...KITTEN_HAS_FAMILY, breed: breedId } },
    ...familyJoinStages,
    { $limit: 1 },
    { $project: { _id: 1 } },
  ]);

  return rows.length > 0;
};

/** Уникальные id справочника у видимых котят — для списков фильтров. */
export const visibleRefIds = async (field: "breed" | "color") => {
  const rows = await KittenModel.aggregate<{ _id: unknown }>([
    { $match: KITTEN_HAS_FAMILY },
    ...familyJoinStages,
    { $group: { _id: `$${field}` } },
  ]);

  // Справочник могли удалить из-под котёнка — null в группировку попадёт,
  // но искать по нему нечего
  return rows.map((row) => row._id).filter(Boolean);
};
