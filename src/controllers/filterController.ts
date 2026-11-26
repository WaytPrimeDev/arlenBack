import {
  createBreedService,
  createColorService,
  deleteBreedService,
  deleteColorService,
  getBreedService,
  getColorService,
  updateBreedService,
  updateColorService,
} from "../services/filterService";
import { Request, Response } from "express";
import createHttpError from "http-errors";
import { z } from "zod";
import { removeTempFiles } from "../utils/images";
import {
  createBreedSchema,
  createColorSchema,
  updateBreedSchema,
  updateColorSchema,
} from "../validation/filterSchemas";

export const getColorController = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  const color = await getColorService();
  res.json({
    status: 200,
    data: color,
  });
};

export const createColorController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const parsed = createColorSchema.safeParse(req.body);
  if (!parsed.success) {
    throw createHttpError(400, z.prettifyError(parsed.error));
  }

  const color = await createColorService(parsed.data);
  res.json({
    status: 200,
    data: color,
  });
};

export const deleteColorController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params as { id: string };
  console.log(id);

  await deleteColorService(id);
  res.json({
    status: 204,
  });
};

export const getBreedController = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  const breed = await getBreedService();
  res.json({
    status: 200,
    data: breed,
  });
};

export const createBreedController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  // Фото породы обязательное: multer кладёт одиночный файл в req.file
  const photo = req.file;
  if (!photo) {
    throw createHttpError(400, "Breed photo is required");
  }

  const parsed = createBreedSchema.safeParse(req.body);
  if (!parsed.success) {
    await removeTempFiles([photo]);
    throw createHttpError(400, z.prettifyError(parsed.error));
  }

  const breed = await createBreedService(parsed.data, photo);
  res.json({
    status: 200,
    data: breed,
  });
};

export const deleteBreedController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params as { id: string };

  await deleteBreedService(id);
  res.json({
    status: 204,
  });
};

//<--------------------------------------------------------------------------------------------------->//
// ОБНОВЛЕНИЕ СПРАВОЧНИКОВ
//<--------------------------------------------------------------------------------------------------->//

export const updateColorController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params as { id: string };

  const parsed = updateColorSchema.safeParse(req.body);
  if (!parsed.success) {
    throw createHttpError(400, z.prettifyError(parsed.error));
  }

  const color = await updateColorService(id, parsed.data);
  res.json({
    status: 200,
    message: "Color updated successfully",
    data: color,
  });
};

export const updateBreedController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params as { id: string };
  // Фото необязательное: прислали — заменяем, нет — остаётся прежнее
  const photo = req.file;

  const parsed = updateBreedSchema.safeParse(req.body);
  if (!parsed.success) {
    if (photo) await removeTempFiles([photo]);
    throw createHttpError(400, z.prettifyError(parsed.error));
  }

  const breed = await updateBreedService(id, parsed.data, photo);
  res.json({
    status: 200,
    message: "Breed updated successfully",
    data: breed,
  });
};
