import { Request, Response, NextFunction } from "express";
import { MulterError } from "multer";

interface HttpError extends Error {
  status?: number;
  code?: string;
}

// Ошибки multer приходят без HTTP-статуса, поэтому раньше становились 500:
// клиент не отличал "файл слишком большой" от падения сервера
const multerStatus = (code: MulterError["code"]) =>
  code === "LIMIT_FILE_SIZE" ? 413 : 400;

export const errorHandler = (
  err: HttpError | unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
  if (err instanceof MulterError) {
    res.status(multerStatus(err.code)).json({
      success: false,
      message: err.message,
      code: err.code,
    });
    return;
  }

  const error = err as HttpError;

  const status = error.status || 500;

  // 500 — это наш сбой, а не ошибка клиента: без лога о нём узнать негде
  if (status >= 500) {
    console.error(`Request failed with ${status}:`, error);
  }

  res.status(status).json({
    success: false,
    message: error.message || "Internal Server Error",
    code: error.code || undefined,
  });
};
