import type { MobileAppKit, MobileBrandFile } from "@erp/contracts";
import type sharp from "sharp";

export type BrandFile = MobileBrandFile & { easProjectId?: string };
type Sharp = typeof sharp;

export function kitProblems(kit: unknown): string[];
export function brandJson(brand: BrandFile): string;
export function iconFromLogo(bytes: Buffer, sharp: Sharp | null): Promise<{ png: Buffer | null; notes: string[] }>;
export function addBrand(
  kit: MobileAppKit | unknown,
  options?: { brandsDir?: string; withLogo?: boolean; fetchImpl?: typeof fetch; sharp?: Sharp | null },
): Promise<{ brand: BrandFile; created: boolean; written: string[]; iconPath: string; notes: string[] }>;
export function nextSteps(brand: BrandFile, platform?: NodeJS.Platform): string[];
