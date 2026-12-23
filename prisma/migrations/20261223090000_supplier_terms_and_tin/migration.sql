-- A supplier's tax number and the days it gives to pay a bill. Both optional.
ALTER TABLE "Supplier" ADD COLUMN "paymentTermsDays" INTEGER,
ADD COLUMN "tin" TEXT;
