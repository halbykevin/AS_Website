// Filing products into the store's own categories from their titles
// (src/catalogCategories.js) — for shops like 961souq.com whose pages carry no
// category at all. Every case here is a real title, and most are the ones that
// decided the order of the rules: the accessory before the device it names,
// the phone before its "12GB RAM", the health monitor before the computer one.

import test from 'node:test'
import assert from 'node:assert/strict'

import { classifyProduct, classifierCategories, normalizeTitle, RULES, TARGETS } from '../src/catalogCategories.js'

const filed = (name, brand = '') => classifyProduct({ name, brand })?.path.join(' > ') ?? null

test('every rule is a real regex — no "\\b" that turned into a backspace', () => {
  for (const [id, src] of RULES) {
    assert.ok(!src.includes('\b'), `rule ${id} contains a backspace character (write \\\\b, not \\b)`)
    assert.doesNotThrow(() => new RegExp(src), id)
  }
})

test('every target is a category path the store can hold (two levels at most)', () => {
  for (const path of Object.values(TARGETS)) assert.ok(path.length >= 1 && path.length <= 2)
  const names = classifierCategories().map((p) => p.join(' > '))
  assert.ok(names.includes('Computers & Gear > Laptops'))
  assert.ok(names.includes('Home & Lifestyle > Toys & Hobbies'))
})

test('titles are normalised: case, accents, punctuation', () => {
  assert.equal(normalizeTitle('USB-C Fēnix® 8 Pro'), ' usb c fenix 8 pro ')
})

test('an accessory is filed as the accessory, not the device it names', () => {
  assert.equal(filed('Pitaka Classic Ultra Slim Case for iPhone 16'), 'Mobiles & Accessories')
  assert.equal(filed('Uniq Optix Camera Lens Protector for iPhone 18 Pro'), 'Mobiles & Accessories')
  assert.equal(filed('Case Logic Huxton 14" Laptop Sleeve'), 'Computers & Gear > Accessories (new)')
  assert.equal(filed('Nintendo Switch OLED Carrying Protective Case Zelda Edition'), 'Gaming & Consoles > Console Accessories')
  assert.equal(filed('Sony PS5 DualSense Wireless Controller'), 'Gaming & Consoles > Console Accessories')
  assert.equal(filed('Spigen AirPods Pro Case Urban Fit'), 'Mobiles & Accessories')
})

test('what comes "with" it is not what it is', () => {
  assert.equal(filed('Sony PlayStation 5 Slim with 2 Controllers'), 'Gaming & Consoles > Consoles')
  assert.equal(filed('Apple AirPods Max with Smart Case'), 'Audio & Video > Headsets and Microphones')
  assert.equal(filed('Microsoft Surface Pro 12" Snapdragon X Plus, Adapter Not included'), 'Computers & Gear > Laptops')
})

test('something "for" a device lands on that device\'s accessory shelf, never as the device', () => {
  assert.equal(filed('Lacoste MagSafe with Bliss Design for iPhone 17 Pro Max'), 'Mobiles & Accessories')
  assert.equal(filed('Red Dead Redemption for Nintendo Switch'), 'Gaming & Consoles > Titles')
  assert.equal(filed('Grip for Insta360 X4'), 'Audio & Video > Cameras')
})

test('phones are phones, even with RAM in the title', () => {
  assert.equal(filed('Samsung Galaxy S25 Ultra 12GB RAM 256GB'), 'Mobiles & Accessories > Phones & Tablets')
  assert.equal(filed('Samsung Galaxy Z Flip 7 256GB'), 'Mobiles & Accessories > Phones & Tablets')
  assert.equal(filed('Apple iPad Pro 13 M4 Chip 1TB'), 'Mobiles & Accessories > Phones & Tablets')
})

test('a computer by its spec sheet, even without the word "laptop"', () => {
  assert.equal(filed('HP 15-fd0143ne Core i5 1335U 8GB 512GB SSD 15.6"'), 'Computers & Gear > Laptops')
  assert.equal(filed('Lenovo LOQ 83DV0072PS - 15.6"'), 'Computers & Gear > Laptops')
  assert.equal(filed('Apple Mac mini M4 Chip 16GB 256GB SSD'), 'Computers & Gear > All Desktops')
})

test('monitors from lines that share a laptop\'s name are monitors', () => {
  assert.equal(filed('MSI Modern MD272QXP 27" WQHD 100Hz Monitor'), 'Computers & Gear > PC Components (new)')
  assert.equal(filed('ASUS ROG Strix XG27ACMES 27" 255Hz Gaming Monitor'), 'Computers & Gear > PC Components (new)')
  assert.equal(filed('Beurer BM 27 Blood Pressure Monitor'), 'Home & Lifestyle > Personal Care & Beauty')
})

test('the IT room: "switch", "band" and "port" in context', () => {
  assert.equal(filed('TP-Link TL-SG105 5-Port 2.5G Desktop Switch'), 'Computers & Gear > Computer Components & Storage')
  assert.equal(filed('TP-Link Archer BE230 Dual Band Wi-Fi 7 Router'), 'Computers & Gear > Computer Components & Storage')
  assert.equal(filed('Aula Win68 HE Magnetic Switch Gaming Keyboard'), 'Computers & Gear > Peripherals')
  assert.equal(filed('Tenda Security Camera PoE IT7 4MP Outdoor'), 'Audio & Video > Cameras')
  assert.equal(filed('Uniq Fluo Garmin Watch Band 22mm'), 'Mobiles & Accessories > Wearable')
})

test('inside the box', () => {
  assert.equal(filed('ASUS DUAL Fan RTX 5060TI 8GB DDR7 OC Edition'), 'Computers & Gear > PC Components (new)')
  assert.equal(filed('Xigmatek Apache Plus 12cm 1500rpm LED Fan'), 'Computers & Gear > PC Components (new)')
  assert.equal(filed('Kingston FURY Beast 16GB DDR5'), 'Computers & Gear > PC Components (new)')
  assert.equal(filed('Seagate Exos 8TB X10 3.5", SATA'), 'Computers & Gear > Computer Components & Storage')
  assert.equal(filed('SanDisk Extreme microSDXC UHS-I Card'), 'Computers & Gear > Computer Components & Storage')
})

test('a speaker with a microSD slot is a speaker', () => {
  assert.equal(filed('Mars Gaming MSB-AXP Bluetooth Speaker | 10W RMS, USB & microSD Support'), 'Audio & Video > Speakers')
})

test('music gear is not a game controller', () => {
  assert.equal(filed('Akai MPD218 USB MIDI Pad Controller'), 'Audio & Video > Headsets and Microphones')
})

test('home & lifestyle', () => {
  assert.equal(filed('LEGO Technic Ferrari 1234 Pieces'), 'Home & Lifestyle > Toys & Hobbies')
  assert.equal(filed('LEGO Star Wars Skywalker Saga PS5'), 'Gaming & Consoles > Titles')
  assert.equal(filed('Beper Waffle Maker BT-602H'), 'Home & Lifestyle > Home Appliances')
  assert.equal(filed('Green Lion Rover Vacuum Tumbler 900 ml'), 'Home & Lifestyle')
  assert.equal(filed('Remington Style Edition Hair Dryer Gift Set'), 'Home & Lifestyle > Personal Care & Beauty')
  assert.equal(filed('Sephora Lip Plumper | 961 Beauty'), 'Home & Lifestyle > Personal Care & Beauty')
  assert.equal(filed('Segway ZING A6 Ninebot eKickScooter'), 'Home & Lifestyle > E-Mobility')
  assert.equal(filed('Govee RGBIC TV Light Bars'), 'Home & Lifestyle > Smart Home & Lighting')
})

// What keeps a shop to what AS sells: sync-catalog leaves out everything filed
// under Home & Lifestyle, so lifestyle goods must land there whatever words
// they share with electronics.
test('lifestyle goods stay lifestyle, whatever words they share with electronics', () => {
  const lifestyle = (n, b = '') => assert.equal(filed(n, b)?.split(' > ')[0], 'Home & Lifestyle', n)
  lifestyle('Beper Skin Scrubber P302VIS003') // "skin" — not a phone skin
  lifestyle('Porodo Lifestyle Chillo Plus Rechargeable Ice Cooling Fan') // not a PC fan
  lifestyle('Porodo Lifestyle 1200W Foldable Hair Dryer 1.8m Cable') // not a cable
  lifestyle('Beper Digital Kitchen Scale Tempered Glass Plate') // not a screen protector
  lifestyle('Hair Dryer 2000W', 'Dyson')
  lifestyle('Green Lion Marly Clutch Bag')
  lifestyle('Switch Foldable Backpack E-Scooter')
  // …while the same brands' and shops' electronics stay electronics.
  assert.equal(filed('Porodo Gaming Wired Mouse 7200 DPI', 'Porodo'), 'Computers & Gear > Peripherals')
  assert.equal(filed('Philips 271V8LA 27" FHD Monitor', 'Philips'), 'Computers & Gear > PC Components (new)')
  assert.equal(filed('Green Lion 2 in 1 Magnetic Car Phone Holder'), 'Mobiles & Accessories')
})

test('the brand gives the department when the title gives nothing', () => {
  assert.equal(filed('Razer Goliathus Speed', 'Razer'), 'Computers & Gear')
  assert.equal(filed('Russell Hobbs Plancha Conviviale', 'Russell Hobbs'), 'Home & Lifestyle')
})

test('nothing to go on: unfiled, so the import hides it rather than guessing', () => {
  assert.equal(filed('Eilik DQ Desert Coating Version'), null)
  assert.equal(filed(''), null)
})
