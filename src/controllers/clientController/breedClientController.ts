import { Request, Response } from "express";

import { parsePaginationParams } from "../../utils/parseParams/pagePaginationParams";
import {
  getBreedFamiliesClientService,
  getBreedKittensClientService,
  getBreedPageClientService,
  getBreedParentsClientService,
  getBreedsListClientService,
} from "../../services/clientServices/breedClientServices";

const pagination = (req: Request) =>
  parsePaginationParams(
    req.query.page as string,
    req.query.perPage as string,
  );

export const getBreedsListClientController = async (
  _req: Request,
  res: Response,
) => {
  const breeds = await getBreedsListClientService();

  res.json({ status: 200, breeds });
};

export const getBreedPageClientController = async (
  req: Request,
  res: Response,
) => {
  const { slug } = req.params as { slug: string };
  const { page, perPage } = pagination(req);

  const data = await getBreedPageClientService(slug, page, perPage);

  res.json({
    status: 200,
    message: "Successfully retrieved breed page",
    ...data,
  });
};

export const getBreedKittensClientController = async (
  req: Request,
  res: Response,
) => {
  const { slug } = req.params as { slug: string };
  const { page, perPage } = pagination(req);
  const color = req.query.color as string | undefined;

  const { items, pagination: meta } = await getBreedKittensClientService(
    slug,
    page,
    perPage,
    color,
  );

  res.json({
    status: 200,
    message: "Successfully retrieved kittens",
    data: items,
    pagination: meta,
  });
};

export const getBreedParentsClientController = async (
  req: Request,
  res: Response,
) => {
  const { slug } = req.params as { slug: string };
  const { page, perPage } = pagination(req);

  const { items, pagination: meta } = await getBreedParentsClientService(
    slug,
    page,
    perPage,
  );

  res.json({
    status: 200,
    message: "Successfully retrieved parents",
    data: items,
    pagination: meta,
  });
};

export const getBreedFamiliesClientController = async (
  req: Request,
  res: Response,
) => {
  const { slug } = req.params as { slug: string };
  const { page, perPage } = pagination(req);

  const { items, pagination: meta } = await getBreedFamiliesClientService(
    slug,
    page,
    perPage,
  );

  res.json({
    status: 200,
    message: "Successfully retrieved families",
    data: items,
    pagination: meta,
  });
};
