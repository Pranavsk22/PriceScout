import { describe, expect, it } from 'vitest';
import {
  detectBlockInterstitial,
  detectLoginWall,
  doesLocationMatchTarget,
  extractPinCode,
  parseEtaMinutes,
  parseInrToPaise,
  parsePackFromText,
  parseStockLimit,
  toSafeStoreUrl,
} from '@/adapters/shared/dom-helpers';

describe('shared live adapter DOM helpers', () => {
  it('parses Indian Rupee display strings to integer paise', () => {
    expect(parseInrToPaise('₹72')).toBe(7200);
    expect(parseInrToPaise('₹1,249.50')).toBe(124950);
    expect(parseInrToPaise('MRP ₹ 299')).toBe(29900);
    expect(parseInrToPaise('Rs. 57.5')).toBe(5750);
    expect(parseInrToPaise('Free')).toBeNull();
    expect(parseInrToPaise('')).toBeNull();
  });

  it('parses single and multipack sizes from subtitles', () => {
    expect(parsePackFromText('500 ml')).toEqual({ packSize: 500, unit: 'ml' });
    expect(parsePackFromText('1 kg')).toEqual({ packSize: 1, unit: 'kg' });
    expect(parsePackFromText('2 x 500 g')).toEqual({ packSize: 1000, unit: 'g' });
    expect(parsePackFromText('6 pcs')).toEqual({ packSize: 6, unit: 'pc' });
    expect(parsePackFromText('1 dozen')).toEqual({ packSize: 1, unit: 'dozen' });
    expect(parsePackFromText('Fresh Pack')).toBeNull();
  });

  it('parses ETAs conservatively and returns null when unknown (FR-46)', () => {
    expect(parseEtaMinutes('11 mins')).toBe(11);
    expect(parseEtaMinutes('Delivery in 8-12 mins')).toBe(12);
    expect(parseEtaMinutes('2 hrs')).toBe(120);
    expect(parseEtaMinutes('Coming soon')).toBeNull();
  });

  it('detects CAPTCHA blocks and login walls accurately', () => {
    expect(detectBlockInterstitial('Just a moment...', 'Verify you are human')).toBe(true);
    expect(detectBlockInterstitial('Zepto', 'Amul Taaza Milk ₹72')).toBe(false);
    expect(detectLoginWall('Enter mobile number to continue')).toBe(true);
    expect(detectLoginWall('Fresh vegetables delivered fast')).toBe(false);
  });

  it('extracts and compares Indian 6-digit PIN codes safely', () => {
    expect(extractPinCode('Peerkankaranai, Chennai 600063')).toBe('600063');
    // Strips Amazon's trailing zero-width non-joiner (\u200c)
    expect(extractPinCode('Deliver to Chennai 600063\u200c')).toBe('600063');
    expect(
      doesLocationMatchTarget('Deliver to Chennai 600063\u200c', '600063', 'Chennai'),
    ).toMatchObject({ matches: true, detectedPin: '600063' });
    expect(
      doesLocationMatchTarget('Peerkankaranai, Chennai 600063', '600063', 'Perungalathur'),
    ).toMatchObject({ matches: true, detectedPin: '600063' });
    expect(
      doesLocationMatchTarget('Indiranagar, Bengaluru 560038', '600063', 'Perungalathur'),
    ).toMatchObject({ matches: false, detectedPin: '560038' });
    expect(
      doesLocationMatchTarget('Perungalathur, Chennai', '600063', 'Perungalathur, Chennai'),
    ).toMatchObject({ matches: true });
    expect(
      doesLocationMatchTarget('Adyar, Chennai', '600063', 'Perungalathur, Chennai'),
    ).toMatchObject({ matches: false });
  });

  it('parses stock limit hints and normalizes safe store URLs', () => {
    expect(parseStockLimit('Only 2 left')).toBe(2);
    expect(parseStockLimit('Max 4 per order')).toBe(4);
    expect(parseStockLimit('In stock')).toBeUndefined();
    expect(toSafeStoreUrl('https://blinkit.com', '/prn/amul-milk/prid/123')).toBe(
      'https://blinkit.com/prn/amul-milk/prid/123',
    );
    expect(toSafeStoreUrl('https://blinkit.com', 'javascript:alert(1)')).toBe(
      'https://blinkit.com',
    );
  });
});
