import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";

import { env } from "./utils/env";
import { router } from "./routers";
import { notFoundRoutes } from "./middlewares/notFoundRoutes";
import { errorHandler } from "./middlewares/errorHandler";

export const startServer = () => {
  const server = express();

  // За прокси (App Engine) req.ip без этого — адрес прокси, а не клиента,
  // и в сессии писался он же
  server.set("trust proxy", true);

  server.use(express.json());
  server.use(
    cors({
      origin: true,
      credentials: true,
    }),
  );

  server.use(cookieParser());
  server.use(router);
  server.use(notFoundRoutes);
  server.use(errorHandler);

  server
    .listen(Number(env.PORT), () => {
      console.log(`Server started on port ${env.PORT}`);
    })
    .on("error", (err) => {
      console.error("Server error:", err);
    });
};
