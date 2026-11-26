import {
  createFamilyService,
  deleteFamilyService,
  getFamiliesServices,
  reorderFamiliesService,
  updateFamilyService,
} from "../services/familyServices";
import { Request, Response } from "express";
import createHttpError from "http-errors";
import { isValidObjectId } from "mongoose";

//<------------------------------------------------------------------------------------------------------>//
// СОЗДАНИЕ СЕМЬИ (Family)
//<------------------------------------------------------------------------------------------------------>//

export const createFamilyController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { name, mom, dad, kittens, displayOrder = 0, breed } = req.body;

  if (!Array.isArray(kittens) || kittens.length === 0) {
    throw createHttpError(400, "Kittens must be a non-empty array");
  }

  const family = await createFamilyService({
    name,
    parents: {
      mom: mom || null,
      dad: dad || null,
    },
    kittens,
    displayOrder,
    breed,
  });

  res.status(201).json({
    status: 201,
    message: "Family created successfully",
    data: family,
  });
};

export const getFamilyController = async (_req: Request, res: Response) => {
  const families = await getFamiliesServices();
  res.json({
    status: 200,
    message: "Families did find",
    data: families,
  });
};

//<------------------------------------------------------------------------------------------------------>//
// УДАЛЕНИЕ СЕМЬИ (Family)
//<------------------------------------------------------------------------------------------------------>//

export const deleteFamilyController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params as { id: string };

  const result = await deleteFamilyService(id);

  res.json({
    status: 200,
    message: result.message,
  });
};

//<------------------------------------------------------------------------------------------------------>//
// ОБНОВЛЕНИЕ СЕМЬИ (Family)
//<------------------------------------------------------------------------------------------------------>//

// "", "null" и null значат "родителя снять", отсутствие ключа — "не трогать"
const normalizeParentId = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const asText = String(value).trim();
  return asText === "" || asText === "null" ? null : asText;
};

/**
 * Родителей принимаем в двух видах: объектом parents: { mom, dad } и плоскими
 * полями mom/dad — как их присылает создание семьи. Раньше читался только
 * parents, поэтому плоский запрос молча не менял ни маму, ни папу.
 */
const parseParentsInput = (body: Record<string, unknown>) => {
  let parents = body.parents;

  if (typeof parents === "string") {
    try {
      parents = JSON.parse(parents);
    } catch {
      // Если не JSON, оставляем как есть
    }
  }

  const source =
    parents && typeof parents === "object"
      ? (parents as Record<string, unknown>)
      : body;

  const result: { mom?: string | null; dad?: string | null } = {};
  if (Object.prototype.hasOwnProperty.call(source, "mom")) {
    result.mom = normalizeParentId(source.mom);
  }
  if (Object.prototype.hasOwnProperty.call(source, "dad")) {
    result.dad = normalizeParentId(source.dad);
  }

  // Ни одного ключа — родителей не трогаем
  return Object.keys(result).length > 0 ? result : undefined;
};

export const updateFamilyController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params as { id: string };

  const parents = parseParentsInput(req.body ?? {});

  let kittens = req.body.kittens;
  if (kittens && typeof kittens === "string") {
    try {
      kittens = JSON.parse(kittens);
    } catch {
      // Если не JSON, оставляем как есть
    }
  }
  if (kittens !== undefined && !Array.isArray(kittens)) {
    throw createHttpError(400, "Kittens must be an array");
  }

  const updatedFamily = await updateFamilyService(id, {
    name: req.body.name,
    displayOrder: req.body.displayOrder,
    breed: req.body.breed,
    parents,
    kittens,
  });

  res.json({
    status: 200,
    message: "Family updated successfully",
    data: updatedFamily,
  });
};

// Своего try/catch здесь нет намеренно: он ловил собственный же 400 и
// переоборачивал его в 500 "server eror" — фронт на пустом orderedIds видел
// падение сервера, а настоящая причина (например, CastError) не доезжала.
// Ошибки и статусы и так сохраняет ctrlWrapper, как во всех контроллерах выше
export const reorderFamiliesController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { orderedIds } = req.body;

  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw createHttpError(400, "Uncorect data format");
  }

  // Мусор вместо id иначе доходит до bulkWrite и падает CastError'ом
  const invalidIds = orderedIds.filter((id) => !isValidObjectId(id));
  if (invalidIds.length > 0) {
    throw createHttpError(
      400,
      `Некорректные id семей: ${invalidIds.join(", ")}`,
    );
  }

  await reorderFamiliesService(orderedIds);

  res.status(200).json({ message: "Order was update" });
};
