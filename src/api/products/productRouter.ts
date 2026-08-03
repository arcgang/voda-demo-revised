import { Router, Request, Response } from "express";
import { z } from "zod";
import { findProduct } from "../../catalog/productStore";

const productIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, {
  message: "productId must contain only lowercase letters, digits, and hyphens.",
});

const router = Router();

router.get("/:productId", (req: Request, res: Response) => {
  const parseResult = productIdSchema.safeParse(req.params.productId);
  if (!parseResult.success) {
    res.status(400).json({
      errorCode: "INVALID_PRODUCT_ID",
      message: "productId must be a non-empty string.",
    });
    return;
  }
  const product = findProduct(parseResult.data);

  if (!product) {
    res.status(404).json({
      errorCode: "PRODUCT_NOT_FOUND",
      message: "The requested product could not be found.",
    });
    return;
  }

  res.status(200).json(product);
});

export { router as productRouter };
