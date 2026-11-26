export enum KittenStatus {
  OFFLINE = "offline",
  ACTIVE = "active",
  BOOKED = "booked",
  OUT = "out",
}

type Parent = {
  mom: string | null;
  dad: string | null;
};

export enum Sex {
  MALE = "male",
  FEMALE = "female",
}

interface ImagesKitten {
  full: string;
  mobile: string;
  thumbnail: string;
  isMain: boolean;
}

type Price = {
  breeding: string | null;
  pet: string | null;
};

/**
 * Данные котёнка на создание — ровно то, что принимает createKittenSchema.
 * status и images сюда не входят: статус ставит схема (offline) либо привязка
 * к семье, а фото собирает сервис из загруженных файлов. Клиент задать их
 * не может — до валидации они уходили в модель вместе с остальным телом.
 */
export interface KittenDataDto {
  nameUa: string;
  nameEn: string;
  // Прислали свой слаг — берём его, иначе бек соберёт из nameEn
  slug?: string;
  color: string;
  birthDay: Date;
  breed: string;
  parentId: Parent;
  sex: Sex;
  price: Price;
  // id ролика YouTube ("dQw4w9WgXcQ") либо null — видео нет
  videoId?: string | null;
}

export interface KittenResponseDto extends KittenDataDto {
  id: string;
  status: KittenStatus;
  images: ImagesKitten[];
}

export interface ParentDataDto {
  nameUa: string;
  nameEn: string;
  slug?: string;
  color: string;
  breed: string;
  sex: Sex;
  kittens?: string[];
}
