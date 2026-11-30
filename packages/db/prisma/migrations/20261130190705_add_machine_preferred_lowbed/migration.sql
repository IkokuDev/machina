-- AlterTable
ALTER TABLE "machine" ADD COLUMN     "preferredLowbedVehicleId" TEXT;

-- AddForeignKey
ALTER TABLE "machine" ADD CONSTRAINT "machine_preferredLowbedVehicleId_fkey" FOREIGN KEY ("preferredLowbedVehicleId") REFERENCES "lowbed_vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
