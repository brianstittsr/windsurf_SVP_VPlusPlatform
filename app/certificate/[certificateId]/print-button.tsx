"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintCertificateButton() {
  return (
    <Button className="bg-[#1478ac] hover:bg-[#318dc1] text-white" onClick={() => window.print()}>
      <Printer className="h-4 w-4 mr-2" />
      Print / Save as PDF
    </Button>
  );
}
