import { Scanner } from "@/components/scanner";
import { BarcodeScanner } from "@/components/barcode-scanner";

export const metadata = { title: "Scan · Plate IQ" };

export default function ScanPage() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="font-display text-2xl">Scan a meal</h1>
        <BarcodeScanner />
      </div>
      <Scanner />
    </div>
  );
}
