-- CreateEnum
CREATE TYPE "product_costing_method" AS ENUM ('AUTOMATIC', 'MANUAL');

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "costing_method" "product_costing_method" NOT NULL DEFAULT 'AUTOMATIC',
ADD COLUMN     "manual_cost" DECIMAL(15,2);
