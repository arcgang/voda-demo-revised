import express from "express";
import { productRouter } from "./api/products/productRouter";

const app = express();

app.use(express.json());

app.use("/api/products", productRouter);

export { app };
