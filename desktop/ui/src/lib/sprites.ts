// Pixel characters, as letter grids with their palettes (drawn by hand).
export const SPRITES = {
 "mito": {
  "w": 26,
  "h": 14,
  "pal": {
   "o": "#8a2f12",
   "a": "#f0642a",
   "b": "#ffb066",
   "e": "#1d1410",
   "w": "#ffffff",
   "p": "#ff8f7a"
  },
  "rows": [
   "........oooooooooo........",
   ".....oooaaaaaaaaaaooo.....",
   "...ooaaabbaaaabbaaaaaoo...",
   "..oaabbaabbaabbaabbaaaaao.",
   ".oaabaaaabaabaaaabaaabaao.",
   ".oabaaaeeaaaaaaaeeaaaabao.",
   "oaabaaaewaaaaaaaewaaaaabao",
   "oabaabaeeaaeaaeaeeaabaabao",
   "oabaabaaappaeeaappaabaabao",
   ".oabaabaaaaaaaaaaaabaabao.",
   ".oaabaabbaabbaabbaabaaao..",
   "..ooaaabaaabaaabaaaaaoo...",
   "....oooaaaaaaaaaaaaooo....",
   ".......oooooooooooo......."
  ]
 },
 "cell": {
  "w": 16,
  "h": 15,
  "pal": {
   "o": "#1f6e5a",
   "a": "#7fe0bf",
   "b": "#c4f5e3",
   "n": "#2fa784",
   "e": "#0f2a22",
   "w": "#ffffff",
   "d": "#3fc49a"
  },
  "rows": [
   ".....oooooo.....",
   "...ooaaaaaaoo...",
   "..oaabbaaaaaao..",
   ".oabbaaaaannaao.",
   ".oabaaaaannnnao.",
   "oaaaeeaaaaeeaaao",
   "oaaaewaaaaewaado",
   "oaaaaaaaaaaaaaao",
   "oadaaaeaaeaaaaao",
   "oaaaaaaeeaaaaaao",
   ".oaaaaaaaaaadao.",
   ".oaadaaaaaaaaao.",
   "..oaaaaaaadaao..",
   "...ooaaaaaaoo...",
   ".....oooooo....."
  ]
 },
 "atp": {
  "w": 14,
  "h": 15,
  "pal": {
   "o": "#8a5a00",
   "a": "#ffcf3a",
   "b": "#fff1a8",
   "e": "#2a1d00",
   "w": "#ffffff"
  },
  "rows": [
   "........oooooo",
   ".......oabbbao",
   "......oabbaao.",
   ".....oabbaao..",
   "....oabaaao...",
   "...oaaeaeaoooo",
   "..oaaaeaeaaaao",
   ".oooooaaaaaao.",
   "....oaaeeaao..",
   "...oaaaaaao...",
   "...oaaaaao....",
   "..oaaaaoo.....",
   "..oaaao.......",
   ".oaao.........",
   ".ooo.........."
  ]
 },
 "membrane": {
  "w": 16,
  "h": 15,
  "pal": {
   "o": "#1d4f9e",
   "a": "#6fa8ff",
   "b": "#bcd6ff",
   "c": "#ffd24a",
   "e": "#0d1b33",
   "w": "#ffffff",
   "l": "#eef4ff"
  },
  "rows": [
   ".....oooooo.....",
   "...ooabaabaoo...",
   "..oabaoooobaao..",
   ".oaaolllllloaao.",
   ".oaolllllllloao.",
   "oacolellllelocao",
   "oaollwllllwlloao",
   "obollllllllllobo",
   "oaolllellellloao",
   "oacollleelllocao",
   ".oaolllllllloao.",
   ".oaaolllllloaao.",
   "..oabaoooobaao..",
   "...ooabaabaoo...",
   ".....oooooo....."
  ]
 },
 "cytoplasm": {
  "w": 16,
  "h": 15,
  "pal": {
   "o": "#6b3fa0",
   "a": "#c9a4ff",
   "b": "#ead9ff",
   "f": "#ffb84a",
   "g": "#d98a1c",
   "e": "#24123a",
   "w": "#ffffff"
  },
  "rows": [
   "......oooo......",
   "....ooaaaaoo....",
   "...oabbaaaaao...",
   "..oabaaaaaaaao..",
   "..oaaeeaaeeaao..",
   ".oaaaewaaewaaao.",
   ".oaaaaaeeaaaaao.",
   "oaaaggggaaaaaaao",
   "oaaagffggggaaaao",
   "oaaagffffffgaaao",
   "oaaagffffffgaaao",
   "oaaaggggggggaaao",
   ".oaaaaaaaaaaaao.",
   "..oooaaooaaooo..",
   "....oo..oo..oo.."
  ]
 },
 "nucleus": {
  "w": 16,
  "h": 15,
  "pal": {
   "o": "#4b2a8a",
   "a": "#9b7bff",
   "b": "#d6c8ff",
   "n": "#6a48d6",
   "c": "#ff7ab8",
   "e": "#160b2e",
   "w": "#ffffff"
  },
  "rows": [
   ".......cc.......",
   ".......oo.......",
   ".......oo.......",
   ".....oooooo.....",
   "...ooabbaaaoo...",
   "..oabbaaaaaaao..",
   ".oabaaaaaannaao.",
   ".oaaeeaaaaeeaao.",
   "oaaaewaaaaewaaao",
   "oaaaaaaaaaaaaaao",
   "oaanaaaeeaaaanao",
   ".oaaaaaaaaaaaao.",
   ".oaanaaaaaanaao.",
   "..ooaaaaaaaaoo..",
   "....oooooooo...."
  ]
 },
 "ribosome": {
  "w": 16,
  "h": 14,
  "pal": {
   "o": "#8a2252",
   "a": "#ff6fa8",
   "b": "#ffc2da",
   "h": "#ffcf3a",
   "k": "#8a5a00",
   "e": "#2e0a1b",
   "w": "#ffffff"
  },
  "rows": [
   "....kkkkkk......",
   "...khhhhhhk.....",
   "..khhhhhhhhk....",
   ".kkkkkkkkkkkk...",
   "..oaaeaaeao.....",
   "..oaawaawao.....",
   "...oaaeeao......",
   "..oooooooooo....",
   ".oabbaaaaaaao...",
   "oabaaaaaaaaaao..",
   "oaaaaaaaaaaaao..",
   "oaaaaaaaaaaaao..",
   ".oaaaaaaaaaao...",
   "..oooooooooo...."
  ]
 }
} as const;
