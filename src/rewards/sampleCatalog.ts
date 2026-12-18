// Contoh katalog. Ganti id, nama, dan URL dengan karakter & aset Huala yang sebenarnya.
import type { Sticker, StickerPack } from './types.ts';

const CDN = 'https://cdn.example.com/huala/stickers';

export const samplePacks: StickerPack[] = [
  { id: 'pack_char_a', characterId: 'char_a', name: 'Huala – Karakter A', publisher: 'Huala', trayIconUrl: `${CDN}/char_a/tray.png`, animated: false },
  { id: 'pack_char_a_anim', characterId: 'char_a', name: 'Huala – Karakter A (Animasi)', publisher: 'Huala', trayIconUrl: `${CDN}/char_a/tray_anim.png`, animated: true },
];

export const sampleStickers: Sticker[] = [
  { id: 'a_hai', packId: 'pack_char_a', characterId: 'char_a', name: 'Hai!', webpUrl: `${CDN}/char_a/hai.webp`, animated: false, emojis: ['👋'], unlock: { type: 'default' } },
  { id: 'a_semangat', packId: 'pack_char_a', characterId: 'char_a', name: 'Semangat!', webpUrl: `${CDN}/char_a/semangat.webp`, animated: false, emojis: ['💪'], unlock: { type: 'milestone', milestone: 'first_quiz' } },
  { id: 'a_pintar', packId: 'pack_char_a', characterId: 'char_a', name: 'Pintar!', webpUrl: `${CDN}/char_a/pintar.webp`, animated: false, emojis: ['🧠', '✨'], unlock: { type: 'milestone', milestone: 'perfect_quiz_1' } },
  { id: 'a_makasih', packId: 'pack_char_a', characterId: 'char_a', name: 'Makasih', webpUrl: `${CDN}/char_a/makasih.webp`, animated: false, emojis: ['🙏'], unlock: { type: 'stars', cost: 15 } },
  { id: 'a_haha', packId: 'pack_char_a', characterId: 'char_a', name: 'Haha', webpUrl: `${CDN}/char_a/haha.webp`, animated: false, emojis: ['😂'], unlock: { type: 'stars', cost: 15 } },
  { id: 'a_menari', packId: 'pack_char_a_anim', characterId: 'char_a', name: 'Menari', webpUrl: `${CDN}/char_a/menari.webp`, animated: true, emojis: ['💃'], unlock: { type: 'stars', cost: 40 } },
];
