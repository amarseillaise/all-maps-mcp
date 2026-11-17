import { z } from 'zod/v4';

const addressSchema = z.record(z.string(), z.string());
const extrasSchema = z.record(z.string(), z.string());
export const nominatimObjectSchema = z.object({
  lat: z.string(),
  lon: z.string(),
  category: z.string().optional(),
  type: z.string().optional(),
  addresstype: z.string().nullable().optional(),
  name: z.string().optional(),
  display_name: z.string(),
  address: addressSchema.optional(),
  boundingbox: z.array(z.string()).length(4).optional(),
  extratags: extrasSchema.nullable().optional(),
}).passthrough();
export const nominatimSearchSchema = z.array(nominatimObjectSchema);
export const nominatimReverseSchema = z.union([
  nominatimObjectSchema,
  z.object({ error: z.string() }).passthrough(),
]);
export type NominatimObject = z.infer<typeof nominatimObjectSchema>;
