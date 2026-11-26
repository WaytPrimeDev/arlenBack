import mongoose from "mongoose";
import { env } from "../utils/env";

export const initMongoDB = async () => {
  try {
    await mongoose.connect(env.MONGODB_STRING);
    console.log(`Mongo connection successfully established!`);
  } catch (error) {
    // Без базы API только отдаёт 500 на каждый запрос, но снаружи выглядит
    // живым — поэтому не поднимаемся вовсе: так сбой видно сразу в логе старта
    console.error("Mongo connection failed, shutting down:", error);
    process.exit(1);
  }
};
