import { FamilyModel } from "../../db/model/family/FamilyModel";
import { attachRefs, resolveBreedId } from "../../utils/filterRefs";
import { KittenModel } from "../../db/model/cats/KittenModel";
import { ParentModel } from "../../db/model/cats/ParentModel";

/**
 * Карточка семьи показывает её котят и родителей, а не их id: иначе фронт
 * на каждую семью добирал бы каждого котёнка отдельным запросом (N+1).
 * Отдаём ровно то, что нужно карточке и ссылке на страницу — клички, слаг,
 * пол, статус, фото и цвет; остальное читается со страницы самой записи.
 */
const CARD_SELECT = "nameUa nameEn slug sex images color";

// model указан явно: сервис семей сам не импортирует эти схемы, а populate
// по имени модели работает только если её успели зарегистрировать раньше.
// Цвет здесь НЕ populate'им: в части старых записей вместо id лежит подпись
// ("n03 (Seal Bicolour)"), и populate ронял бы CastError'ом весь список.
// Его подставляет attachRefs ниже — битая ссылка приходит как color: null
const KITTENS_POPULATE = {
  path: "kittens",
  model: KittenModel,
  select: `${CARD_SELECT} status videoId`,
};

// parents — вложенный объект с двумя ссылками, поэтому пути полные
const PARENTS_POPULATE = [
  { path: "parents.mom", model: ParentModel, select: CARD_SELECT },
  { path: "parents.dad", model: ParentModel, select: CARD_SELECT },
];

export const getFamiliesClientServices = async (
  page: number,
  perPage: number,
  breed?: string,
) => {
  const skipCount = (page - 1) * perPage;

  // 1. Динамически собираем фильтр. breed приходит как id справочника:
  //    сначала убеждаемся, что такая порода есть, иначе вернули бы пустой список
  const filter: any = {};
  if (breed) {
    // breed — слаг из URL клиента либо id
    filter.breed = await resolveBreedId(breed);
  }

  // 2. Запускаем подсчет и поиск параллельно
  const [totalItems, items] = await Promise.all([
    FamilyModel.countDocuments(filter), // Считаем только те семьи, которые подходят под фильтр
    FamilyModel.find(filter) // Ищем нужную страницу
      .sort({ displayOrder: 1 }) // Сортируем по порядку отображения (0, 1, 2...)
      .skip(skipCount)
      .limit(perPage)
      .populate(KITTENS_POPULATE) // котята карточки — объектами, а не id
      .populate(PARENTS_POPULATE) // мама и папа — тоже
      .lean(), // Ускоряем чтение "только для вывода"
  ]);

  // 3. Справочники подставляем руками — одна битая ссылка даёт null,
  //    а не 500 на весь список
  const families = items as Record<string, any>[];
  await Promise.all([
    attachRefs(families, "breed"),
    attachRefs(
      families.flatMap((family) => family.kittens ?? []),
      "color",
    ),
    attachRefs(
      families.flatMap((family) => [
        family.parents?.mom,
        family.parents?.dad,
      ]),
      "color",
    ),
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
