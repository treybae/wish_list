-- Trey's private "Pew" list (asked for on 2026-12-02), with items from Primary
-- Arms, Dead Air and Ranger Point. Names, prices and pictures as the product pages showed them
-- that day. Private: only Trey, signed in, can see this list or its items.
INSERT OR IGNORE INTO lists (id, name, is_private, is_main, created_at, updated_at) VALUES
  ('kxczq3x9cx5b', 'Pew', 1, 0, '2026-12-02T08:40:00.000Z', '2026-12-02T08:40:00.000Z');

INSERT OR IGNORE INTO items (id, list_id, name, url, price_cents, notes, priority, kind, image_url, created_at, updated_at) VALUES
  ('a0b6e6da-5b6e-4201-a369-20f4811a4bb5', 'kxczq3x9cx5b',
   'Streamlight TLR-7 HL-X Multi-Fuel Tactical Weapon Light - 1000 Lumens - Rechargeable SL-B9 - FDE',
   'https://www.primaryarms.com/streamlight-tlr-7-hl-x-rail-mount-light-1000-lumens-high-low-switch-black',
   19999, NULL, 2, 'want',
   'https://image.primaryarms.com/production/SSP%20Applications/NetSuite%20Inc.%20-%20SCA%20Mont%20Blanc/Development/img/69459_01.jpg',
   '2026-12-02T08:40:00.001Z', '2026-12-02T08:40:00.001Z'),
  ('c2f3a519-f7a5-474c-aa76-e46b33d5d549', 'kxczq3x9cx5b',
   'Holosun DMS GL6 Enclosed Pistol Red Dot Sight - 2 MOA - Fits Glock Gen6 OR',
   'https://www.primaryarms.com/holosun-dms-red-dot-sight-fits-glock-gen-6-2-moa-dms-gl6-2-parent?quantity=1&reticle=Red%202%20MOA',
   28999, 'Red 2 MOA reticle', 2, 'want',
   'https://image.primaryarms.com/production/SSP%20Applications/NetSuite%20Inc.%20-%20SCA%20Mont%20Blanc/Development/img/DMS-GL6-2-PARENT_01.jpg',
   '2026-12-02T08:40:00.002Z', '2026-12-02T08:40:00.002Z'),
  ('e52489bb-7da3-4b64-aadc-38b23fa53331', 'kxczq3x9cx5b',
   'Dead Air Primal: Multi-Caliber Big Bore 458 Suppressor',
   'https://deadairsilencers.com/silencers/primal/',
   89900, NULL, 2, 'want',
   'https://cdn11.bigcommerce.com/s-ldghm7ewbc/products/252/images/2138/l%25252F314%25252Fh%2525252F328%2525252Fu%252525252F066%252525252Fprimal_black__71776__47345__34147__43644.1784271001.386.513.png?c=1',
   '2026-12-02T08:40:00.003Z', '2026-12-02T08:40:00.003Z'),
  ('057589fd-16b2-44bb-96c0-373b066e1bd4', 'kxczq3x9cx5b',
   'Henry x Rifle Trigger Kit',
   'https://rangerpointstore.com/henry-trigger-kit',
   4500, NULL, 2, 'want',
   'https://cdn11.bigcommerce.com/s-kxlnizhy7c/products/564/images/4293/henry-firearms-henry-x-rifle-trigger-kit__45310.1767983979.500.750.jpg?c=2',
   '2026-12-02T08:40:00.004Z', '2026-12-02T08:40:00.004Z'),
  ('677ee5e6-922c-4fd1-bd68-a03c4427a48d', 'kxczq3x9cx5b',
   'Henry Big Boy Rifle Upgraded One Piece Firing Pin (357 mag, 44 mag, 45 colt)',
   'https://rangerpointstore.com/henry-big-boy-one-piece-firing-pin',
   3900, NULL, 2, 'want',
   'https://cdn11.bigcommerce.com/s-kxlnizhy7c/products/714/images/5087/henry-firearms-henry-big-boy-rifle-upgraded-one-piece-firing-pin-357-mag-44-mag-45-colt__93301.1770664783.500.750.jpg?c=2',
   '2026-12-02T08:40:00.005Z', '2026-12-02T08:40:00.005Z'),
  ('5a210f23-3ee6-43c8-89cb-077b27ae1e01', 'kxczq3x9cx5b',
   'M-LOK 45-70 cartridge holder | 450M Cartridge Quiver Six Rounds | 45 70 Ammo Holder',
   'https://rangerpointstore.com/mlok-45-70-govt-six-round-cartridge-holder',
   5900, NULL, 2, 'want',
   'https://cdn11.bigcommerce.com/s-kxlnizhy7c/products/445/images/4618/m-lok-45-70-cartridge-holder-or-450m-cartridge-quiver-six-rounds-or-45-70-ammo-holder__16568.1767984610.500.750.jpg?c=2',
   '2026-12-02T08:40:00.006Z', '2026-12-02T08:40:00.006Z');
