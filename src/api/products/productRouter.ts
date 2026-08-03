import { Router, Request, Response } from "express";
import { findProduct } from "../../catalog/productStore";

const router = Router();

router.get("/:productId", (req: Request, res: Response) => {
  const product = findProduct(req.params.productId);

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
