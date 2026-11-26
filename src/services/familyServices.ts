import { FamilyModel } from "../db/model/family/FamilyModel";
import { KittenModel } from "../db/model/cats/KittenModel";
import { ParentModel } from "../db/model/cats/ParentModel";
import createHttpError from "http-errors";
import { isValidObjectId, Types } from "mongoose";
import { assertBreedExists, attachRefs, BREED_POPULATE } from "../utils/filterRefs";
import { KittenStatus } from "../interface/kittenTypes";

/**
 * Котёнок попадает в каталог только вместе с семьёй (см. familyGate), поэтому
 * привязка к семье — это и есть момент его публикации: offline переводим в
 * active. booked и out оставляем как есть: это ручные статусы продажи, и
 * перезаписывать их пересохранением семьи нельзя.
 */
const ACTIVATE_ON_FAMILY = {
  filter: { status: KittenStatus.OFFLINE },
  set: { status: KittenStatus.ACTIVE },
} as const;

type RefId = Types.ObjectId | string;

/**
 * Котёнок живёт ровно в одной семье, и истинная — последняя привязка.
 * Поэтому перед записью новой семьи вычищаем её котят из массивов kittens
 * всех прежних семей и из списков Kittens их родителей.
 *
 * Без этого связь оставалась двойной: у котёнка familyId указывал на новую
 * семью, а в старой его id так и лежал в массиве. Такая семья выглядела
 * непустой, и deleteFamilyService навсегда отвечал на неё 409 —
 * удалить её было нельзя никак.
 */
const detachKittensFromOtherFamilies = async (
  kittenIds: string[],
  keepFamilyId: RefId,
) => {
  const ids = kittenIds.filter(Boolean);
  if (ids.length === 0) return;

  const staleFamilies = await FamilyModel.find({
    _id: { $ne: keepFamilyId },
    kittens: { $in: ids },
  }).select("_id parents");

  if (staleFamilies.length === 0) return;

  await FamilyModel.updateMany(
    { _id: { $in: staleFamilies.map((family) => family._id) } },
    { $pull: { kittens: { $in: ids } } },
  );

  // Родители прежних семей тоже теряют этих котят. Родителям НОВОЙ семьи
  // котята прописываются ниже по коду, поэтому порядок важен: сначала
  // отвязка, потом $addToSet
  const staleParents = [
    ...new Set(
      staleFamilies
        .flatMap((family) => [family.parents?.mom, family.parents?.dad])
        .filter(Boolean)
        .map(String),
    ),
  ];

  if (staleParents.length > 0) {
    await ParentModel.updateMany(
      { _id: { $in: staleParents } },
      { $pull: { Kittens: { $in: ids } } },
    );
  }
};

export interface CreateFamilyData {
  breed: string;
  name: string;
  parents: {
    mom: string;
    dad: string;
  };
  kittens: string[];
  displayOrder: number;
}

//<------------------------------------------------------------------------------------------------------>//
// СОЗДАНИЕ СЕМЬИ (Family)
//<------------------------------------------------------------------------------------------------------>//

export const createFamilyService = async (data: CreateFamilyData) => {
  // breed — только id из справочника пород
  await assertBreedExists(data.breed);

  const lastFamily = await FamilyModel.findOne().sort({ displayOrder: -1 });

  const nextOrder = lastFamily ? lastFamily.displayOrder + 1 : 0;
  const family = await FamilyModel.create({
    name: data.name,
    parents: {
      mom: data.parents.mom,
      dad: data.parents.dad,
    },
    kittens: data.kittens,
    displayOrder: nextOrder,
    breed: data.breed,
  });

  // 1.1 Эти котята могли числиться в другой семье — она больше не их
  await detachKittensFromOtherFamilies(data.kittens, family._id);

  // 2. Добавляем ID котят в массивы Kittens у мамы и папы (используем $addToSet для избежания дубликатов)
  if (data.parents.mom) {
    await ParentModel.updateOne(
      { _id: data.parents.mom },
      {
        $addToSet: {
          Kittens: { $each: data.kittens },
          familyId: family._id,
        },
      },
    );
  }

  if (data.parents.dad) {
    await ParentModel.updateOne(
      { _id: data.parents.dad },
      {
        $addToSet: {
          Kittens: { $each: data.kittens },
          familyId: family._id,
        },
      },
    );
  }

  // 3. Обновляем документы котят: записываем ID мамы, папы и семьи
  await KittenModel.updateMany(
    { _id: { $in: data.kittens } },
    {
      $set: {
        "parentId.mom": data.parents.mom,
        "parentId.dad": data.parents.dad,
        familyId: family._id,
      },
    },
  );

  // 4. Котята семьи становятся видимыми клиенту — поднимаем им статус
  await KittenModel.updateMany(
    { _id: { $in: data.kittens }, ...ACTIVATE_ON_FAMILY.filter },
    { $set: ACTIVATE_ON_FAMILY.set },
  );

  await family.populate(BREED_POPULATE);

  return {
    ...family.toObject(),
    parents: {
      mom: family.parents.mom?.toString() || null,
      dad: family.parents.dad?.toString() || null,
    },
    kittens: family.kittens.map((id) => id.toString()),
  };
};

export const getFamiliesServices = async () => {
  // Породу подставляем руками, а не populate: запись с подписью вместо id
  // ("BLH") иначе уронила бы CastError'ом весь список, и админка не получила
  // бы ни одной семьи. Битая ссылка приходит как breed: null
  const families = await FamilyModel.find().sort({ displayOrder: 1 }).lean();
  await attachRefs(families, "breed");
  return families;
};

//<------------------------------------------------------------------------------------------------------>//
// УДАЛЕНИЕ СЕМЬИ (Family)
//<------------------------------------------------------------------------------------------------------>//

export const deleteFamilyService = async (familyId: string) => {
  // 1. Проверяем, существует ли семья в БД
  if (!isValidObjectId(familyId)) {
    throw createHttpError(400, `Семья: некорректный id "${familyId}"`);
  }

  const family = await FamilyModel.findById(familyId);
  if (!family) {
    throw createHttpError(404, "Family not found");
  }

  // Семью с котятами не удаляем: иначе удаление молча обнуляло бы у них
  // familyId и parentId и выбрасывало их из каталога. Сначала админ сам
  // отвязывает котят через update, потом удаляет семью.
  // Оставшиеся родители удалению не мешают — ссылку на семью у них просто чистим ниже.
  // Смотрим и на состав самой семьи, и на обратные ссылки котят: они могли разъехаться.
  const hasKittens =
    (family.kittens ?? []).filter(Boolean).length > 0 ||
    Boolean(await KittenModel.exists({ familyId: family._id }));

  if (hasKittens) {
    throw createHttpError(
      409,
      "Cannot delete family: there are kittens associated with it",
    );
  }

  // 2. Снимаем ссылку на семью у родителей. Фильтруем по самой ссылке, а не по
  //    текущим мама/папа: родителя могли снять из семьи, оставив familyId у него.
  await ParentModel.updateMany(
    { familyId: family._id },
    // Используем family._id (объект), а не familyId (строку)
    { $pull: { familyId: family._id } },
  );

  // 3. Удаляем документ семьи из БД
  await FamilyModel.findByIdAndDelete(familyId);

  return { message: "Family successfully deleted" };
};

//<------------------------------------------------------------------------------------------------------>//
// ОБНОВЛЕНИЕ СЕМЬИ (Family) - С СИНХРОНИЗАЦИЕЙ ДВУНАПРАВЛЕННЫХ СВЯЗЕЙ
//<------------------------------------------------------------------------------------------------------>//

interface UpdateFamilyData {
  name?: string;
  displayOrder?: number; // Порядок отображения в UI
  breed?: string;
  parents?: {
    mom?: string | null;
    dad?: string | null;
  };
  kittens?: string[]; // Новый массив котят
}

const toIdString = (value: unknown) => (value ? String(value) : null);

export const assertParentExists = async (
  id: string,
  role: "мама" | "папа",
) => {
  if (!isValidObjectId(id)) {
    throw createHttpError(400, `Родитель (${role}): некорректный id "${id}"`);
  }
  if (!(await ParentModel.exists({ _id: id }))) {
    throw createHttpError(400, `Родитель (${role}) с id "${id}" не найден`);
  }
};

export const updateFamilyService = async (
  familyId: string,
  data: UpdateFamilyData,
) => {
  // 1. Проверяем, существует ли семья в БД
  const family = await FamilyModel.findById(familyId);
  if (!family) {
    throw createHttpError(404, "Family not found");
  }

  if (data.breed !== undefined) {
    await assertBreedExists(data.breed);
  }

  // 2. Считаем итоговые значения.
  //    Ключ не прислали — поле не трогаем; прислали null — родителя снимаем.
  //    Без различия "нет ключа" и "null" снять маму было невозможно.
  const oldMom = toIdString(family.parents?.mom);
  const oldDad = toIdString(family.parents?.dad);

  const parentsInput = data.parents ?? {};
  const momProvided = Object.prototype.hasOwnProperty.call(parentsInput, "mom");
  const dadProvided = Object.prototype.hasOwnProperty.call(parentsInput, "dad");

  const newMom = momProvided ? toIdString(parentsInput.mom) : oldMom;
  const newDad = dadProvided ? toIdString(parentsInput.dad) : oldDad;

  // Несуществующий id родителя иначе молча лёг бы в базу ссылкой в никуда
  await Promise.all([
    newMom && newMom !== oldMom
      ? assertParentExists(newMom, "мама")
      : Promise.resolve(),
    newDad && newDad !== oldDad
      ? assertParentExists(newDad, "папа")
      : Promise.resolve(),
  ]);

  const oldKittens = (family.kittens ?? []).map((id) => id.toString());
  const newKittens = data.kittens
    ? [...new Set(data.kittens.map((id) => id.toString()))]
    : oldKittens;

  // 3. Пишем сам документ семьи
  if (data.name !== undefined) family.set("name", data.name);
  if (data.displayOrder !== undefined)
    family.set("displayOrder", data.displayOrder);
  if (data.breed !== undefined) family.set("breed", data.breed);
  if (momProvided || dadProvided) {
    family.set("parents", { mom: newMom, dad: newDad });
  }
  if (data.kittens) family.set("kittens", newKittens);

  await family.save();

  // Пришедшие в семью котята уходят из своих прежних семей
  await detachKittensFromOtherFamilies(newKittens, family._id);

  // 4. СИНХРОНИЗАЦИЯ КОТЯТ
  const removedKittens = oldKittens.filter((id) => !newKittens.includes(id));

  // Котят, выбывших из семьи, отвязываем полностью
  if (removedKittens.length > 0) {
    await KittenModel.updateMany(
      { _id: { $in: removedKittens } },
      {
        // Без семьи котёнок исчезает из каталога, поэтому и статус возвращаем
        // в offline: иначе он остаётся "активным", нигде не показываясь.
        $set: {
          familyId: null,
          "parentId.mom": null,
          "parentId.dad": null,
          status: KittenStatus.OFFLINE,
        },
      },
    );
  }

  // Всем котятам семьи прописываем текущих родителей — именно здесь смена
  // мамы/папы доезжает до котят. Раньше это делалось только для вновь
  // добавленных котят, поэтому у остальных оставался прежний родитель.
  if (newKittens.length > 0) {
    await KittenModel.updateMany(
      { _id: { $in: newKittens } },
      {
        $set: {
          familyId: family._id,
          "parentId.mom": newMom,
          "parentId.dad": newDad,
        },
      },
    );

    // Добавленный в семью котёнок публикуется, значит статус offline снимаем
    await KittenModel.updateMany(
      { _id: { $in: newKittens }, ...ACTIVATE_ON_FAMILY.filter },
      { $set: ACTIVATE_ON_FAMILY.set },
    );
  }

  // 5. СИНХРОНИЗАЦИЯ РОДИТЕЛЕЙ
  const currentParents = [...new Set([newMom, newDad].filter(Boolean))] as string[];
  const removedParents = [oldMom, oldDad].filter(
    (id): id is string => Boolean(id) && !currentParents.includes(id!),
  );
  const involvedParents = [
    ...new Set([oldMom, oldDad, newMom, newDad].filter(Boolean)),
  ] as string[];

  // Выбывших котят убираем из списков всех причастных родителей
  if (removedKittens.length > 0 && involvedParents.length > 0) {
    await ParentModel.updateMany(
      { _id: { $in: involvedParents } },
      { $pull: { Kittens: { $in: removedKittens } } },
    );
  }

  // Снятый родитель теряет и семью, и её котят
  if (removedParents.length > 0) {
    await ParentModel.updateMany(
      { _id: { $in: removedParents } },
      {
        $pull: {
          familyId: family._id,
          Kittens: { $in: [...new Set([...oldKittens, ...newKittens])] },
        },
      },
    );
  }

  // Текущий родитель получает семью и всех её котят ($addToSet без дублей)
  if (currentParents.length > 0) {
    await ParentModel.updateMany(
      { _id: { $in: currentParents } },
      {
        $addToSet: {
          familyId: family._id,
          ...(newKittens.length > 0 ? { Kittens: { $each: newKittens } } : {}),
        },
      },
    );
  }

  await family.populate(BREED_POPULATE);

  return {
    ...family.toObject(),
    parents: {
      mom: toIdString(family.parents?.mom),
      dad: toIdString(family.parents?.dad),
    },
    kittens: (family.kittens ?? []).map((id) => id.toString()),
  };
};


export const reorderFamiliesService = async (orderedIds: string[]) => {
  const bulkOperations = orderedIds.map((id, index) => ({
    updateOne: {
      filter: { _id: id },
      update: { $set: { displayOrder: index } },
    },
  }));

  // Выполняем все обновления за один запрос
  await FamilyModel.bulkWrite(bulkOperations);
  return;
};

//<------------------------------------------------------------------------------------------------------>//
// ОБЩИЕ ХЕЛПЕРЫ: ПУСТАЯ СЕМЬЯ
//<------------------------------------------------------------------------------------------------------>//

/**
 * Семья удаляемого котёнка. Связь записана с двух сторон, и у части записей
 * заполнена только одна: у старых котят нет familyId, хотя в family.kittens
 * они числятся. Поэтому смотрим сначала на прямую ссылку, потом на обратную.
 */
export const findFamilyOfKitten = async (kitten: {
  _id: RefId;
  familyId?: RefId | null;
}) => {
  if (kitten.familyId) {
    const byRef = await FamilyModel.findById(kitten.familyId);
    if (byRef) return byRef;
  }
  return FamilyModel.findOne({ kittens: kitten._id });
};

/**
 * Сколько у семьи осталось ЖИВЫХ котят. Считаем документы в коллекции, а не
 * длину family.kittens: в массиве остаются id уже удалённых котят, из-за чего
 * пустая семья выглядит непустой. Учитываем обе связи — у части котят
 * заполнена только одна из них.
 *
 * excludeKittenId оставлен нарочно: подсчёт верен и до удаления документа.
 */
export const countFamilyKittens = async (
  family: { _id: RefId; kittens?: RefId[] },
  excludeKittenId?: RefId,
) =>
  KittenModel.countDocuments({
    ...(excludeKittenId ? { _id: { $ne: excludeKittenId } } : {}),
    $or: [
      { familyId: family._id },
      { _id: { $in: (family.kittens ?? []).filter(Boolean) } },
    ],
  } as Record<string, unknown>);

/**
 * Удаление записи семьи без проверки состава: вызывается там, где пустота уже
 * доказана подсчётом (удаление последнего котёнка). Ссылку на семью у
 * родителей снимаем по самой ссылке, а не по текущим мама/папа: родителя
 * могли снять из семьи, оставив familyId у него.
 */
export const removeFamilyRecord = async (familyId: RefId) => {
  await ParentModel.updateMany({ familyId } as Record<string, unknown>, {
    $pull: { familyId },
  });
  await FamilyModel.findByIdAndDelete(familyId);
};
