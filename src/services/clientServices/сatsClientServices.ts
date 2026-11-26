import createHttpError from "http-errors";
import { Types } from "mongoose";
import { KittenModel } from "../../db/model/cats/KittenModel";
import { ParentModel } from "../../db/model/cats/ParentModel";
import {
  assertColorExists,
  FILTER_POPULATE,
  filterLookupStages,
  resolveBreedId,
} from "../../utils/filterRefs";
import {
  familyJoinStages,
  hasAnyExistingFamily,
  hasExistingFamily,
  KITTEN_HAS_FAMILY,
} from "../../utils/familyGate";

export const getParentClientService = async (
  page: number,
  perPage: number,
  breedId?: string,
) => {
  const skipCount = (page - 1) * perPage;

  // Создаем единый фильтр: только те родители, у которых есть хотя бы одна семья.
  // familyId у родителя — массив, поэтому проверяем наличие первого элемента:
  // пустой массив [] не равен null, и фильтр по { $ne: null } пропускал всех.
  const filter: Record<string, unknown> = { "familyId.0": { $exists: true } };

  // Страница породы просит только своих родителей
  if (breedId) {
    filter.breed = breedId;
  }

  // Запускаем оба запроса параллельно
  const [totalItems, items] = await Promise.all([
    ParentModel.countDocuments(filter), // Считаем только отфильтрованных
    ParentModel.find(filter) // Ищем только отфильтрованных
      .sort({ createdAt: -1 })
      .skip(skipCount)
      .limit(perPage)
      .populate(FILTER_POPULATE),
  ]);

  const totalPages = Math.ceil(totalItems / perPage);

  return {
    items,
    pagination: {
      page,
      perPage,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  };
};

export const getKittensClientService = async (
  page: number,
  perPage: number,
  color?: string,
  breed?: string,
) => {
  const skipCount = (page - 1) * perPage;

  // 1. Базовый фильтр: только котята, у которых железно есть семья
  const matchStage: any = { ...KITTEN_HAS_FAMILY };
  // Цвет — только id; порода принимается и слагом (он стоит в URL клиента),
  // и id. В документе котёнка лежит ObjectId, поэтому слаг переводим в id
  if (color) {
    await assertColorExists(color);
    matchStage.color = new Types.ObjectId(color);
  }

  if (breed) {
    matchStage.breed = new Types.ObjectId(await resolveBreedId(breed));
  }

  const result = await KittenModel.aggregate([
    // Применяем динамический фильтр на самом первом шаге для максимальной скорости!
    { $match: matchStage },

    // 2-3. Подтягиваем семью и распаковываем её. Общие стадии: тем же куском
    // правило видимости проверяется в остальных выборках
    ...familyJoinStages,

    // 4. Сортируем: сначала по displayOrder семьи, затем по свежести котят
    {
      $sort: {
        "familyData.displayOrder": 1,
        createdAt: -1,
      },
    },

    // 5. Пагинация и подсчет общего количества с учетом примененных фильтров
    {
      $facet: {
        metadata: [{ $count: "totalItems" }],
        items: [
          { $skip: skipCount },
          { $limit: perPage },

          // Подставляем породу и цвет из справочников
          ...filterLookupStages,

          // Очищаем временный объект семьи перед отправкой JSON
          {
            $project: {
              familyData: 0,
            },
          },
        ],
      },
    },
  ]);

  const items = result[0].items;
  const totalItems = result[0].metadata[0]?.totalItems || 0;
  const totalPages = Math.ceil(totalItems / perPage);

  return {
    items,
    pagination: {
      page,
      perPage,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  };
};

/**
 * Чтение по одной записи. Правило видимости здесь то же, что в списках выше:
 * нет живой семьи — 404, а не страница. Иначе котёнок, снятый с семьи,
 * остаётся открыт по старой ссылке, хотя из каталога уже исчез.
 */
const assertKittenVisible = async (familyId: unknown) => {
  if (!(await hasExistingFamily(familyId))) {
    throw createHttpError(404, "Kitten not found");
  }
};

const assertParentVisible = async (familyIds: unknown) => {
  if (!(await hasAnyExistingFamily(familyIds))) {
    throw createHttpError(404, "Parent not found");
  }
};

export const getKittenByIdClientService = async (id: string) => {
  const kitten = await KittenModel.findById(id)
    .populate(FILTER_POPULATE)
    .lean();
  if (!kitten) {
    throw createHttpError(404, "Kitten not found");
  }
  await assertKittenVisible(kitten.familyId);
  return kitten;
};

export const getParentByIdClientService = async (id: string) => {
  const parent = await ParentModel.findById(id)
    .populate(FILTER_POPULATE)
    .lean();
  if (!parent) {
    throw createHttpError(404, "Parent not found");
  }
  await assertParentVisible(parent.familyId);
  return parent;
};

/**
 * Котёнок по слагу из URL клиента. Отдельная выборка, а не поиск в списке:
 * страница котёнка открывается по прямой ссылке, без каталога.
 */
export const getKittenBySlugClientService = async (slug: string) => {
  const kitten = await KittenModel.findOne({ slug: slug.trim().toLowerCase() })
    .populate(FILTER_POPULATE)
    .lean();

  if (!kitten) {
    throw createHttpError(404, "Kitten not found");
  }
  await assertKittenVisible(kitten.familyId);
  return kitten;
};

export const getParentBySlugClientService = async (slug: string) => {
  const parent = await ParentModel.findOne({ slug: slug.trim().toLowerCase() })
    .populate(FILTER_POPULATE)
    .lean();

  if (!parent) {
    throw createHttpError(404, "Parent not found");
  }
  await assertParentVisible(parent.familyId);
  return parent;
};
