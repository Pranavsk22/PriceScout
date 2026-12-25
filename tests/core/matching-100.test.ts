import { describe, expect, it } from 'vitest';
import {
  evaluateMatch,
  parseGroceryLine,
  type Listing,
  type MatchLabel,
  type StoreId,
  type Unit,
} from '@/core';

interface BenchmarkCase {
  readonly query: string;
  readonly expected: MatchLabel;
  readonly listing: {
    readonly title: string;
    readonly brand?: string;
    readonly variant?: string;
    readonly packSize?: number;
    readonly unit?: Unit;
  };
}

function makeListing(storeId: StoreId, idx: number, c: BenchmarkCase['listing']): Listing {
  return {
    storeId,
    productId: `bench-${idx}`,
    title: c.title,
    brand: c.brand,
    variant: c.variant,
    packSize: c.packSize,
    unit: c.unit,
    mrpPaise: 10000,
    pricePaise: 9500,
    availability: 'available',
    offers: [],
    productUrl: `https://example.com/p/${idx}`,
  };
}

/**
 * SRS T2.4 & Goal G3: 100-query Indian grocery matching benchmark.
 * Covers exact matches, unit conversions (kg/g, l/ml, dozen/pc), Hindi synonyms,
 * multi-word variants, brand mismatches, pack-size traps, and unrelated same-brand traps.
 * Target: >= 90% accuracy on Exact matches (and overall precision).
 */
const BENCHMARK_CASES: readonly BenchmarkCase[] = [
  // --- 1..50: Expected EXACT matches ---
  {
    query: 'Amul Taaza Toned Milk 1L',
    expected: 'exact',
    listing: {
      title: 'Amul Taaza Toned Fresh Milk',
      brand: 'Amul',
      variant: 'toned',
      packSize: 1000,
      unit: 'ml',
    },
  },
  {
    query: 'Amul Taaza Toned Milk 500 ml',
    expected: 'exact',
    listing: {
      title: 'Amul Taaza Toned Milk Pouch',
      brand: 'Amul',
      variant: 'toned',
      packSize: 0.5,
      unit: 'l',
    },
  },
  {
    query: 'Mother Dairy Full Cream Milk 1L',
    expected: 'exact',
    listing: {
      title: 'Mother Dairy Full Cream Milk',
      brand: 'Mother Dairy',
      variant: 'full cream',
      packSize: 1,
      unit: 'l',
    },
  },
  {
    query: 'Nandini Toned Milk 500 ml',
    expected: 'exact',
    listing: {
      title: 'Nandini GoodLife Toned Milk',
      brand: 'Nandini',
      variant: 'toned',
      packSize: 500,
      unit: 'ml',
    },
  },
  {
    query: 'Amul Double Toned Milk 1L',
    expected: 'exact',
    listing: {
      title: 'Amul Double Toned Milk Tetra',
      brand: 'Amul',
      variant: 'double toned',
      packSize: 1,
      unit: 'l',
    },
  },
  {
    query: 'Aashirvaad Whole Wheat Atta 5 kg',
    expected: 'exact',
    listing: {
      title: 'Aashirvaad Shudh Chakki Whole Wheat Atta',
      brand: 'Aashirvaad',
      variant: 'whole wheat',
      packSize: 5000,
      unit: 'g',
    },
  },
  {
    query: 'Aashirvaad Whole Wheat Atta 10 kg',
    expected: 'exact',
    listing: {
      title: 'Aashirvaad Whole Wheat Atta',
      brand: 'Aashirvaad',
      variant: 'whole wheat',
      packSize: 10,
      unit: 'kg',
    },
  },
  {
    query: 'Tata Salt Iodised 1 kg',
    expected: 'exact',
    listing: {
      title: 'Tata Vacuum Evaporated Iodised Salt',
      brand: 'Tata',
      variant: 'iodised',
      packSize: 1000,
      unit: 'g',
    },
  },
  {
    query: 'Tata Salt Rock 1 kg',
    expected: 'exact',
    listing: {
      title: 'Tata Rock Salt',
      brand: 'Tata',
      variant: 'rock',
      packSize: 1,
      unit: 'kg',
    },
  },
  {
    query: 'Fortune Sunlite Refined Oil 1 L',
    expected: 'exact',
    listing: {
      title: 'Fortune Sunlite Refined Sunflower Oil',
      brand: 'Fortune',
      variant: 'refined',
      packSize: 1000,
      unit: 'ml',
    },
  },
  {
    query: 'Saffola Gold Oil 1 L',
    expected: 'exact',
    listing: {
      title: 'Saffola Gold Cooking Oil',
      brand: 'Saffola',
      variant: 'gold',
      packSize: 1,
      unit: 'l',
    },
  },
  {
    query: 'Daawat Basmati Rice 5 kg',
    expected: 'exact',
    listing: {
      title: 'Daawat Rozana Basmati Rice',
      brand: 'Daawat',
      variant: 'basmati',
      packSize: 5,
      unit: 'kg',
    },
  },
  {
    query: 'India Gate Basmati Rice 1 kg',
    expected: 'exact',
    listing: {
      title: 'India Gate Classic Basmati Rice',
      brand: 'India Gate',
      variant: 'basmati',
      packSize: 1000,
      unit: 'g',
    },
  },
  {
    query: 'Maggi Masala Noodles 280g',
    expected: 'exact',
    listing: {
      title: 'Maggi 2-Minute Masala Noodles',
      brand: 'Maggi',
      variant: 'masala',
      packSize: 280,
      unit: 'g',
    },
  },
  {
    query: 'Maggi Masala Noodles 560 g',
    expected: 'exact',
    listing: {
      title: 'Maggi Masala Instant Noodles',
      brand: 'Maggi',
      variant: 'masala',
      packSize: 560,
      unit: 'g',
    },
  },
  {
    query: 'Britannia Brown Bread 400g',
    expected: 'exact',
    listing: {
      title: 'Britannia 100% Brown Bread',
      brand: 'Britannia',
      variant: 'brown',
      packSize: 400,
      unit: 'g',
    },
  },
  {
    query: 'Harvest Gold White Bread 400g',
    expected: 'exact',
    listing: {
      title: 'Harvest Gold White Bread',
      brand: 'Harvest Gold',
      variant: 'white',
      packSize: 400,
      unit: 'g',
    },
  },
  {
    query: 'Modern Multigrain Bread 400g',
    expected: 'exact',
    listing: {
      title: 'Modern Multigrain Bread',
      brand: 'Modern',
      variant: 'multigrain',
      packSize: 400,
      unit: 'g',
    },
  },
  {
    query: 'Brown Eggs 6 pcs',
    expected: 'exact',
    listing: { title: 'Farm Fresh Brown Eggs', variant: 'brown', packSize: 6, unit: 'pc' },
  },
  {
    query: 'White Eggs 1 dozen',
    expected: 'exact',
    listing: { title: 'White Egg Tray', variant: 'white', packSize: 12, unit: 'pc' },
  },
  {
    query: 'Amul Butter Salted 100g',
    expected: 'exact',
    listing: {
      title: 'Amul Pasteurised Salted Butter',
      brand: 'Amul',
      variant: 'salted',
      packSize: 100,
      unit: 'g',
    },
  },
  {
    query: 'Amul Butter Unsalted 500g',
    expected: 'exact',
    listing: {
      title: 'Amul Unsalted Butter',
      brand: 'Amul',
      variant: 'unsalted',
      packSize: 500,
      unit: 'g',
    },
  },
  {
    query: 'Amul Paneer 200g',
    expected: 'exact',
    listing: { title: 'Amul Fresh Malai Paneer', brand: 'Amul', packSize: 200, unit: 'g' },
  },
  {
    query: 'Milky Mist Curd 400g',
    expected: 'exact',
    listing: { title: 'Milky Mist Set Curd', brand: 'Milky Mist', packSize: 400, unit: 'g' },
  },
  {
    query: 'Dahi 500g',
    expected: 'exact',
    listing: { title: 'Fresh Curd Cup', packSize: 500, unit: 'g' },
  },
  {
    query: 'Pyaaz 1 kg',
    expected: 'exact',
    listing: { title: 'Fresh Onion', packSize: 1000, unit: 'g' },
  },
  {
    query: 'Aloo 2 kg',
    expected: 'exact',
    listing: { title: 'New Potato', packSize: 2, unit: 'kg' },
  },
  {
    query: 'Tamatar 500g',
    expected: 'exact',
    listing: { title: 'Desi Tomato', packSize: 500, unit: 'g' },
  },
  {
    query: 'Bhindi 250g',
    expected: 'exact',
    listing: { title: 'Tender Okra', packSize: 250, unit: 'g' },
  },
  {
    query: 'Chawal 1 kg',
    expected: 'exact',
    listing: { title: 'Sona Masoori Rice', packSize: 1000, unit: 'g' },
  },
  {
    query: 'Cheeni 1 kg',
    expected: 'exact',
    listing: { title: 'Refined Sugar', packSize: 1, unit: 'kg' },
  },
  {
    query: 'Namak 1 kg',
    expected: 'exact',
    listing: { title: 'Crystal Salt', packSize: 1, unit: 'kg' },
  },
  {
    query: 'Banana 1 dozen',
    expected: 'exact',
    listing: { title: 'Robusta Bananas', packSize: 12, unit: 'pc' },
  },
  {
    query: 'Apple 1 kg',
    expected: 'exact',
    listing: { title: 'Shimla Apples', packSize: 1000, unit: 'g' },
  },
  {
    query: 'Red Label Tea 500g',
    expected: 'exact',
    listing: {
      title: 'Brooke Bond Red Label Tea',
      brand: 'Red Label',
      packSize: 500,
      unit: 'g',
    },
  },
  {
    query: 'Taj Mahal Tea 250g',
    expected: 'exact',
    listing: { title: 'Taj Mahal Leaf Tea', brand: 'Taj Mahal', packSize: 250, unit: 'g' },
  },
  {
    query: 'Nescafe Classic Coffee 90g',
    expected: 'exact',
    listing: {
      title: 'Nescafe Classic Instant Coffee',
      brand: 'Nescafe',
      variant: 'classic',
      packSize: 90,
      unit: 'g',
    },
  },
  {
    query: 'Bru Coffee 100g',
    expected: 'exact',
    listing: { title: 'Bru Instant Coffee', brand: 'Bru', packSize: 100, unit: 'g' },
  },
  {
    query: 'Surf Excel Detergent 1 kg',
    expected: 'exact',
    listing: {
      title: 'Surf Excel Easy Wash Detergent',
      brand: 'Surf Excel',
      packSize: 1,
      unit: 'kg',
    },
  },
  {
    query: 'Ariel Detergent 2 kg',
    expected: 'exact',
    listing: {
      title: 'Ariel Matic Front Load Detergent',
      brand: 'Ariel',
      packSize: 2000,
      unit: 'g',
    },
  },
  {
    query: 'Tide Detergent 1 kg',
    expected: 'exact',
    listing: { title: 'Tide Plus Detergent Powder', brand: 'Tide', packSize: 1, unit: 'kg' },
  },
  {
    query: 'Vim Dishwash Gel 500 ml',
    expected: 'exact',
    listing: { title: 'Vim Lemon Dishwash Gel', brand: 'Vim', packSize: 0.5, unit: 'l' },
  },
  {
    query: 'Dettol Handwash 200 ml',
    expected: 'exact',
    listing: { title: 'Dettol Original Handwash', brand: 'Dettol', packSize: 200, unit: 'ml' },
  },
  {
    query: 'Lizol Cleaner 1 L',
    expected: 'exact',
    listing: {
      title: 'Lizol Surface Cleaner Citrus',
      brand: 'Lizol',
      packSize: 1000,
      unit: 'ml',
    },
  },
  {
    query: 'Colgate Toothpaste 200g',
    expected: 'exact',
    listing: {
      title: 'Colgate Strong Teeth Toothpaste',
      brand: 'Colgate',
      packSize: 200,
      unit: 'g',
    },
  },
  {
    query: 'Quaker Oats 1 kg',
    expected: 'exact',
    listing: { title: 'Quaker Rolled Oats', brand: 'Quaker', packSize: 1, unit: 'kg' },
  },
  {
    query: 'Dabur Honey 500g',
    expected: 'exact',
    listing: { title: 'Dabur 100% Pure Honey', brand: 'Dabur', packSize: 500, unit: 'g' },
  },
  {
    query: 'Kissan Jam 500g',
    expected: 'exact',
    listing: { title: 'Kissan Mixed Fruit Jam', brand: 'Kissan', packSize: 500, unit: 'g' },
  },
  {
    query: 'Organic India Honey 500g',
    expected: 'exact',
    listing: {
      title: 'Organic India Wild Forest Honey',
      brand: 'Organic India',
      packSize: 500,
      unit: 'g',
    },
  },
  {
    query: 'Parle Biscuits 250g',
    expected: 'exact',
    listing: { title: 'Parle-G Gold Biscuit Pack', brand: 'Parle', packSize: 250, unit: 'g' },
  },

  // --- 51..75: Expected SIMILAR (pack size / brand / variant mismatch) ---
  {
    query: 'Amul Taaza Toned Milk 1L',
    expected: 'similar',
    listing: {
      title: 'Amul Taaza Toned Milk',
      brand: 'Amul',
      variant: 'toned',
      packSize: 500,
      unit: 'ml',
    },
  },
  {
    query: 'Amul Taaza Toned Milk 1L',
    expected: 'similar',
    listing: {
      title: 'Mother Dairy Taaza Toned Milk',
      brand: 'Mother Dairy',
      variant: 'toned',
      packSize: 1,
      unit: 'l',
    },
  },
  {
    query: 'Amul Taaza Toned Milk 1L',
    expected: 'similar',
    listing: {
      title: 'Amul Gold Full Cream Milk',
      brand: 'Amul',
      variant: 'full cream',
      packSize: 1,
      unit: 'l',
    },
  },
  {
    query: 'Aashirvaad Whole Wheat Atta 5 kg',
    expected: 'similar',
    listing: {
      title: 'Aashirvaad Whole Wheat Atta',
      brand: 'Aashirvaad',
      variant: 'whole wheat',
      packSize: 10,
      unit: 'kg',
    },
  },
  {
    query: 'Aashirvaad Whole Wheat Atta 5 kg',
    expected: 'similar',
    listing: {
      title: 'Fortune Whole Wheat Atta',
      brand: 'Fortune',
      variant: 'whole wheat',
      packSize: 5,
      unit: 'kg',
    },
  },
  {
    query: 'Aashirvaad Whole Wheat Atta 5 kg',
    expected: 'similar',
    listing: {
      title: 'Aashirvaad Multigrain Atta',
      brand: 'Aashirvaad',
      variant: 'multigrain',
      packSize: 5,
      unit: 'kg',
    },
  },
  {
    query: 'Tata Salt Iodised 1 kg',
    expected: 'similar',
    listing: {
      title: 'Tata Iodised Salt',
      brand: 'Tata',
      variant: 'iodised',
      packSize: 500,
      unit: 'g',
    },
  },
  {
    query: 'Tata Salt Iodised 1 kg',
    expected: 'similar',
    listing: {
      title: 'Aashirvaad Iodised Salt',
      brand: 'Aashirvaad',
      variant: 'iodised',
      packSize: 1,
      unit: 'kg',
    },
  },
  {
    query: 'Tata Salt Iodised 1 kg',
    expected: 'similar',
    listing: {
      title: 'Tata Rock Salt',
      brand: 'Tata',
      variant: 'rock',
      packSize: 1,
      unit: 'kg',
    },
  },
  {
    query: 'Maggi Masala Noodles 280g',
    expected: 'similar',
    listing: {
      title: 'Maggi Masala Noodles',
      brand: 'Maggi',
      variant: 'masala',
      packSize: 140,
      unit: 'g',
    },
  },
  {
    query: 'Maggi Masala Noodles 280g',
    expected: 'similar',
    listing: {
      title: 'Nestle Masala Noodles',
      brand: 'Nestle',
      variant: 'masala',
      packSize: 280,
      unit: 'g',
    },
  },
  {
    query: 'Fortune Sunlite Refined Oil 1 L',
    expected: 'similar',
    listing: {
      title: 'Fortune Sunlite Refined Oil',
      brand: 'Fortune',
      variant: 'refined',
      packSize: 500,
      unit: 'ml',
    },
  },
  {
    query: 'Fortune Sunlite Refined Oil 1 L',
    expected: 'similar',
    listing: {
      title: 'Saffola Sunlite Refined Oil',
      brand: 'Saffola',
      variant: 'refined',
      packSize: 1,
      unit: 'l',
    },
  },
  {
    query: 'Brown Eggs 6 pcs',
    expected: 'similar',
    listing: { title: 'Brown Eggs', variant: 'brown', packSize: 12, unit: 'pc' },
  },
  {
    query: 'Brown Eggs 6 pcs',
    expected: 'similar',
    listing: { title: 'White Eggs', variant: 'white', packSize: 6, unit: 'pc' },
  },
  {
    query: 'Amul Butter Salted 100g',
    expected: 'similar',
    listing: {
      title: 'Amul Salted Butter',
      brand: 'Amul',
      variant: 'salted',
      packSize: 500,
      unit: 'g',
    },
  },
  {
    query: 'Amul Butter Salted 100g',
    expected: 'similar',
    listing: {
      title: 'Amul Unsalted Butter',
      brand: 'Amul',
      variant: 'unsalted',
      packSize: 100,
      unit: 'g',
    },
  },
  {
    query: 'Britannia Brown Bread 400g',
    expected: 'similar',
    listing: {
      title: 'Britannia White Bread',
      brand: 'Britannia',
      variant: 'white',
      packSize: 400,
      unit: 'g',
    },
  },
  {
    query: 'Britannia Brown Bread 400g',
    expected: 'similar',
    listing: {
      title: 'Modern Brown Bread',
      brand: 'Modern',
      variant: 'brown',
      packSize: 400,
      unit: 'g',
    },
  },
  {
    query: 'Daawat Basmati Rice 5 kg',
    expected: 'similar',
    listing: {
      title: 'Daawat Basmati Rice',
      brand: 'Daawat',
      variant: 'basmati',
      packSize: 1,
      unit: 'kg',
    },
  },
  {
    query: 'Daawat Basmati Rice 5 kg',
    expected: 'similar',
    listing: {
      title: 'India Gate Basmati Rice',
      brand: 'India Gate',
      variant: 'basmati',
      packSize: 5,
      unit: 'kg',
    },
  },
  {
    query: 'Dabur Honey 500g',
    expected: 'similar',
    listing: { title: 'Dabur Honey', brand: 'Dabur', packSize: 250, unit: 'g' },
  },
  {
    query: 'Dabur Honey 500g',
    expected: 'similar',
    listing: { title: 'Patanjali Honey', brand: 'Patanjali', packSize: 500, unit: 'g' },
  },
  {
    query: 'Surf Excel Detergent 1 kg',
    expected: 'similar',
    listing: { title: 'Ariel Detergent', brand: 'Ariel', packSize: 1, unit: 'kg' },
  },
  {
    query: 'Vim Dishwash Gel 500 ml',
    expected: 'similar',
    listing: { title: 'Vim Dishwash Gel', brand: 'Vim', packSize: 250, unit: 'ml' },
  },

  // --- 76..100: Expected REJECTED (different product, same brand traps) ---
  {
    query: 'Amul Taaza Toned Milk 1L',
    expected: 'rejected',
    listing: { title: 'Amul Pasteurised Butter', brand: 'Amul', packSize: 100, unit: 'g' },
  },
  {
    query: 'Amul Taaza Toned Milk 1L',
    expected: 'rejected',
    listing: { title: 'Amul Dark Chocolate Bar', brand: 'Amul', packSize: 150, unit: 'g' },
  },
  {
    query: 'Aashirvaad Whole Wheat Atta 5 kg',
    expected: 'rejected',
    listing: {
      title: 'Aashirvaad Instant Poha',
      brand: 'Aashirvaad',
      packSize: 500,
      unit: 'g',
    },
  },
  {
    query: 'Aashirvaad Whole Wheat Atta 5 kg',
    expected: 'rejected',
    listing: { title: 'Aashirvaad Svasti Ghee', brand: 'Aashirvaad', packSize: 1, unit: 'l' },
  },
  {
    query: 'Tata Salt Iodised 1 kg',
    expected: 'rejected',
    listing: { title: 'Tata Sampann Toor Dal', brand: 'Tata', packSize: 1, unit: 'kg' },
  },
  {
    query: 'Tata Salt Iodised 1 kg',
    expected: 'rejected',
    listing: { title: 'Tata Tea Gold', brand: 'Tata', packSize: 500, unit: 'g' },
  },
  {
    query: 'Maggi Masala Noodles 280g',
    expected: 'rejected',
    listing: { title: 'Maggi Tomato Ketchup', brand: 'Maggi', packSize: 500, unit: 'g' },
  },
  {
    query: 'Maggi Masala Noodles 280g',
    expected: 'rejected',
    listing: { title: 'Maggi Coconut Milk Powder', brand: 'Maggi', packSize: 150, unit: 'g' },
  },
  {
    query: 'Fortune Sunlite Refined Oil 1 L',
    expected: 'rejected',
    listing: { title: 'Fortune Chakki Atta', brand: 'Fortune', packSize: 5, unit: 'kg' },
  },
  {
    query: 'Fortune Sunlite Refined Oil 1 L',
    expected: 'rejected',
    listing: { title: 'Fortune Soya Chunks', brand: 'Fortune', packSize: 200, unit: 'g' },
  },
  {
    query: 'Britannia Brown Bread 400g',
    expected: 'rejected',
    listing: {
      title: 'Britannia Good Day Cookies',
      brand: 'Britannia',
      packSize: 200,
      unit: 'g',
    },
  },
  {
    query: 'Britannia Brown Bread 400g',
    expected: 'rejected',
    listing: {
      title: 'Britannia Cheese Slices',
      brand: 'Britannia',
      packSize: 200,
      unit: 'g',
    },
  },
  {
    query: 'Brown Eggs 6 pcs',
    expected: 'rejected',
    listing: { title: 'Fresh Paneer Block', packSize: 200, unit: 'g' },
  },
  {
    query: 'Onion 1 kg',
    expected: 'rejected',
    listing: { title: 'Fresh Garlic', packSize: 250, unit: 'g' },
  },
  {
    query: 'Potato 1 kg',
    expected: 'rejected',
    listing: { title: 'Green Chilli', packSize: 100, unit: 'g' },
  },
  {
    query: 'Tomato 500g',
    expected: 'rejected',
    listing: { title: 'Fresh Carrot', packSize: 500, unit: 'g' },
  },
  {
    query: 'Banana 1 dozen',
    expected: 'rejected',
    listing: { title: 'Kinnow Orange', packSize: 1, unit: 'kg' },
  },
  {
    query: 'Dabur Honey 500g',
    expected: 'rejected',
    listing: { title: 'Dabur Chyawanprash', brand: 'Dabur', packSize: 500, unit: 'g' },
  },
  {
    query: 'Nescafe Classic Coffee 90g',
    expected: 'rejected',
    listing: { title: 'Maggi Masala-ae-Magic', brand: 'Maggi', packSize: 72, unit: 'g' },
  },
  {
    query: 'Surf Excel Detergent 1 kg',
    expected: 'rejected',
    listing: { title: 'Vim Dishwash Bar', brand: 'Vim', packSize: 300, unit: 'g' },
  },
  {
    query: 'Dettol Handwash 200 ml',
    expected: 'rejected',
    listing: { title: 'Dettol Antiseptic Liquid', brand: 'Dettol', packSize: 250, unit: 'ml' },
  },
  {
    query: 'Colgate Toothpaste 200g',
    expected: 'rejected',
    listing: { title: 'Colgate ZigZag Toothbrush', brand: 'Colgate', packSize: 1, unit: 'pc' },
  },
  {
    query: 'Red Label Tea 500g',
    expected: 'rejected',
    listing: { title: 'Bru Filter Coffee', brand: 'Bru', packSize: 200, unit: 'g' },
  },
  {
    query: 'Quaker Oats 1 kg',
    expected: 'rejected',
    listing: {
      title: 'Saffola Masala Curry Paste',
      brand: 'Saffola',
      packSize: 200,
      unit: 'g',
    },
  },
  {
    query: 'Lizol Cleaner 1 L',
    expected: 'rejected',
    listing: { title: 'Harpic Toilet Brush', brand: 'Harpic', packSize: 1, unit: 'pc' },
  },
];

describe('SRS T2.4 & Goal G3: 100-query matching benchmark', () => {
  it('achieves >= 90% accuracy on Exact matches across 100 Indian grocery queries', () => {
    expect(BENCHMARK_CASES).toHaveLength(100);

    let exactTotal = 0;
    let exactCorrect = 0;
    let overallCorrect = 0;
    const failures: string[] = [];

    BENCHMARK_CASES.forEach((tc, idx) => {
      const item = parseGroceryLine(tc.query, idx);
      expect(item).not.toBeNull();
      const result = evaluateMatch(item!, makeListing('zepto', idx, tc.listing));

      if (tc.expected === 'exact') {
        exactTotal += 1;
        if (result.label === 'exact') exactCorrect += 1;
      }
      if (result.label === tc.expected) {
        overallCorrect += 1;
      } else {
        failures.push(
          `#${idx + 1} "${tc.query}" vs "${tc.listing.title}": expected=${tc.expected} got=${result.label} (${result.reasons.join('; ')})`,
        );
      }
    });

    const exactAccuracy = exactCorrect / exactTotal;
    const overallAccuracy = overallCorrect / BENCHMARK_CASES.length;

    expect(
      exactAccuracy,
      `Exact accuracy ${(exactAccuracy * 100).toFixed(1)}% below 90%. Failures:\n${failures.join('\n')}`,
    ).toBeGreaterThanOrEqual(0.9);
    expect(
      overallAccuracy,
      `Overall accuracy ${(overallAccuracy * 100).toFixed(1)}% below 90%. Failures:\n${failures.join('\n')}`,
    ).toBeGreaterThanOrEqual(0.9);
  });
});
