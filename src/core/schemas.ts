import { z } from 'zod';
import { ALL_STORE_IDS } from './models';

export const storeIdSchema = z.enum(ALL_STORE_IDS);

export const unitSchema = z.enum(['g', 'kg', 'ml', 'l', 'pc', 'pack', 'dozen']);

export const paiseSchema = z.number().int().min(0);

export const addressTagSchema = z.enum(['Home', 'Work', 'Parents', 'Other']);

export const addressSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(60),
  tag: addressTagSchema.optional(),
  streetHint: z.string().max(120).optional(),
  text: z.string().min(1).max(300),
  pinCode: z.string().regex(/^\d{6}$/, 'PIN code must be 6 digits'),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export const storeLocationSchema = z.object({
  label: z.string().optional(),
  text: z.string(),
  pinCode: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  matchesTarget: z.boolean(),
  serviceable: z.boolean().optional(),
  mismatchReason: z.string().optional(),
});

export const sessionStateSchema = z.object({
  status: z.enum([
    'ready',
    'login_needed',
    'wrong_address',
    'not_serviceable',
    'blocked',
    'link_only',
    'error',
  ]),
  message: z.string().optional(),
  loggedIn: z.boolean(),
  existingCartItemCount: z.number().int().min(0).optional(),
});

export const requestedItemSchema = z.object({
  id: z.string().min(1),
  rawText: z.string(),
  name: z.string().min(1).max(160),
  brand: z.string().max(80).optional(),
  variant: z.string().max(80).optional(),
  packSize: z.number().positive().optional(),
  unit: unitSchema.optional(),
  packFormat: z.string().max(40).optional(),
  clarified: z.boolean().optional(),
  quantity: z.number().int().min(1).max(99),
  allowOtherBrands: z.boolean(),
  allowOtherPackSizes: z.boolean(),
});

export const offerSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('multi_buy'),
    buyQty: z.number().int().positive(),
    freeQty: z.number().int().positive(),
    label: z.string().min(1),
  }),
  z.object({
    kind: z.literal('bundle_price'),
    bundleQty: z.number().int().positive(),
    bundlePricePaise: paiseSchema,
    label: z.string().min(1),
  }),
  z.object({
    kind: z.literal('note_only'),
    noteType: z.enum(['coupon', 'bank', 'wallet']),
    label: z.string().min(1),
  }),
]);

export const listingAvailabilitySchema = z.enum([
  'available',
  'not_serviceable',
  'out_of_stock',
  'not_found',
  'could_not_check',
]);

export const listingSchema = z.object({
  storeId: storeIdSchema,
  productId: z.string().min(1),
  title: z.string().min(1).max(240),
  brand: z.string().optional(),
  variant: z.string().optional(),
  packSize: z.number().positive().optional(),
  unit: unitSchema.optional(),
  mrpPaise: paiseSchema,
  pricePaise: paiseSchema,
  membershipPricePaise: paiseSchema.optional(),
  isMemberActive: z.boolean().optional(),
  availability: listingAvailabilitySchema,
  stockLimit: z.number().int().min(0).optional(),
  etaMinutes: z.number().int().min(1).nullable().optional(),
  etaLabel: z.string().nullable().optional(),
  offers: z.array(offerSchema),
  imageUrl: z.string().url().optional(),
  productUrl: z.string().url(),
  reason: z.string().optional(),
});

export const cartDiscountRuleSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  minSubtotalPaise: paiseSchema,
  discountPaise: paiseSchema,
  stackable: z.boolean().optional(),
});

export const feeRulesSchema = z.object({
  deliveryFeePaise: paiseSchema,
  freeDeliveryThresholdPaise: paiseSchema.nullable(),
  handlingFeePaise: paiseSchema,
  platformFeePaise: paiseSchema,
  smallCartFeePaise: paiseSchema,
  smallCartThresholdPaise: paiseSchema.nullable(),
  surgeFeePaise: paiseSchema,
  surgeLabel: z.string().optional(),
  cartDiscounts: z.array(cartDiscountRuleSchema),
  etaMinutes: z.number().int().min(1).nullable(),
  etaLabel: z.string().nullable(),
  isAcceptingOrders: z.boolean(),
  notAcceptingReason: z.string().optional(),
});

export const simulationScenarioSchema = z.enum([
  'default',
  'case_a',
  'case_b',
  'edge_cases',
  'worst_case',
]);

export const storeIntegrationModeSchema = z.enum(['live', 'link_only', 'simulated']);

export const storeSettingsSchema = z.object({
  enabled: z.boolean(),
  riskAcceptedAt: z.number().optional(),
  mode: storeIntegrationModeSchema,
  hasMembership: z.boolean().optional(),
});

export const appSettingsSchema = z.object({
  maxStores: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  bestTolerancePaise: paiseSchema,
  simulationMode: z.boolean(),
  simulationScenario: simulationScenarioSchema,
  stores: z.object({
    zepto: storeSettingsSchema,
    blinkit: storeSettingsSchema,
    instamart: storeSettingsSchema,
    bigbasket: storeSettingsSchema,
    amazon: storeSettingsSchema,
    flipkart: storeSettingsSchema,
  }),
  optionalAiKey: z.string().optional(),
  onboardingCompleted: z.boolean().optional(),
});

export const itemPurchasePatternSchema = z.object({
  key: z.string().min(1),
  name: z.string().min(1).max(160),
  brand: z.string().max(80).optional(),
  variant: z.string().max(80).optional(),
  packSize: z.number().positive().optional(),
  unit: unitSchema.optional(),
  lastQuantity: z.number().int().min(1).max(99),
  quantities: z.array(z.number().int().min(1).max(99)).max(12),
  timestamps: z.array(z.number()).max(12),
  customIntervalDays: z.number().int().min(1).max(365).optional(),
});

export const productChoiceSchema = z.object({
  key: z.string().min(1),
  storeId: storeIdSchema,
  productId: z.string().min(1),
  title: z.string().min(1),
  packSize: z.number().positive().optional(),
  unit: unitSchema.optional(),
  confirmedAt: z.number(),
});

export const savedListSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  rawText: z.string(),
  items: z.array(requestedItemSchema).max(20),
  updatedAt: z.number(),
});

/**
 * Typed messages between Side Panel / Options UI and the MV3 Background Service Worker.
 * Every incoming message is validated with Zod (NFR-07).
 */
export const extensionMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('START_RUN'),
    address: addressSchema,
    items: z.array(requestedItemSchema).min(1).max(20),
    simulationMode: z.boolean().optional(),
    simulationScenario: simulationScenarioSchema.optional(),
  }),
  z.object({
    type: z.literal('CANCEL_RUN'),
  }),
  z.object({
    type: z.literal('RETRY_STORE'),
    storeId: storeIdSchema,
    confirmLocationMatches: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('GET_RUN_STATE'),
  }),
  z.object({
    type: z.literal('VERIFY_STORE_CART'),
    storeId: storeIdSchema,
    lines: z.array(
      z.object({
        itemId: z.string().min(1),
        listing: listingSchema,
        quantity: z.number().int().min(1).max(99),
      }),
    ),
    allowExistingCart: z.boolean(),
  }),
  z.object({
    type: z.literal('OPEN_STORE_URL'),
    url: z.string().url(),
  }),
  z.object({
    type: z.literal('CLEAR_ALL_DATA'),
  }),
  z.object({
    type: z.literal('CHECK_ITEM_OPTIONS'),
    item: requestedItemSchema,
    address: addressSchema,
  }),
]);

export type ExtensionMessage = z.infer<typeof extensionMessageSchema>;

export const photonFeatureSchema = z.object({
  geometry: z.object({
    type: z.literal('Point'),
    coordinates: z.tuple([z.number(), z.number()]), // [lng, lat]
  }),
  properties: z.object({
    name: z.string().optional(),
    street: z.string().optional(),
    housenumber: z.string().optional(),
    district: z.string().optional(),
    suburb: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    postcode: z.string().optional(),
    country: z.string().optional(),
    countrycode: z.string().optional(),
  }),
});

export const photonResponseSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(photonFeatureSchema),
});
