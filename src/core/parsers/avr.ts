/**
 * AVR (avr-gcc) memory sizes. The generic avr linker scripts declare
 * family-wide limits (e.g. "data 0x800060 0xffa0", "text 0x0 0x20000"), so
 * usage percentages would be meaningless. When the start-up object names the
 * device (crtm328p.o → ATmega328P) the real flash / SRAM / EEPROM sizes are
 * applied to the regions instead.
 */
import type { MemoryRegion, TargetInfo } from '../model.ts'

interface AvrDevice {
  name: string
  flash: number
  ramStart: number
  ram: number
  eeprom: number
}

const K = 1024
const D = (name: string, flash: number, ramStart: number, ram: number, eeprom: number): AvrDevice => ({ name, flash, ramStart, ram, eeprom })

/** Keyed by the crt suffix (crt<key>.o). Sizes from the device datasheets. */
const AVR_DEVICES: Record<string, AvrDevice> = {
  m48: D('ATmega48', 4 * K, 0x100, 512, 256),
  m48p: D('ATmega48P', 4 * K, 0x100, 512, 256),
  m88: D('ATmega88', 8 * K, 0x100, 1 * K, 512),
  m88p: D('ATmega88P', 8 * K, 0x100, 1 * K, 512),
  m168: D('ATmega168', 16 * K, 0x100, 1 * K, 512),
  m168p: D('ATmega168P', 16 * K, 0x100, 1 * K, 512),
  m328: D('ATmega328', 32 * K, 0x100, 2 * K, 1 * K),
  m328p: D('ATmega328P', 32 * K, 0x100, 2 * K, 1 * K),
  m328pb: D('ATmega328PB', 32 * K, 0x100, 2 * K, 1 * K),
  m8: D('ATmega8', 8 * K, 0x60, 1 * K, 512),
  m16: D('ATmega16', 16 * K, 0x60, 1 * K, 512),
  m32: D('ATmega32', 32 * K, 0x60, 2 * K, 1 * K),
  m64: D('ATmega64', 64 * K, 0x100, 4 * K, 2 * K),
  m128: D('ATmega128', 128 * K, 0x100, 4 * K, 4 * K),
  m164p: D('ATmega164P', 16 * K, 0x100, 1 * K, 512),
  m324p: D('ATmega324P', 32 * K, 0x100, 2 * K, 1 * K),
  m644p: D('ATmega644P', 64 * K, 0x100, 4 * K, 2 * K),
  m1284p: D('ATmega1284P', 128 * K, 0x100, 16 * K, 4 * K),
  m640: D('ATmega640', 64 * K, 0x200, 8 * K, 4 * K),
  m1280: D('ATmega1280', 128 * K, 0x200, 8 * K, 4 * K),
  m2560: D('ATmega2560', 256 * K, 0x200, 8 * K, 4 * K),
  m2561: D('ATmega2561', 256 * K, 0x200, 8 * K, 4 * K),
  m16u2: D('ATmega16U2', 16 * K, 0x100, 512, 512),
  m32u4: D('ATmega32U4', 32 * K, 0x100, 2560, 1 * K),
  tn13: D('ATtiny13', 1 * K, 0x60, 64, 64),
  tn25: D('ATtiny25', 2 * K, 0x60, 128, 128),
  tn45: D('ATtiny45', 4 * K, 0x60, 256, 256),
  tn85: D('ATtiny85', 8 * K, 0x60, 512, 512),
  tn84: D('ATtiny84', 8 * K, 0x60, 512, 512),
  tn2313: D('ATtiny2313', 2 * K, 0x60, 128, 128),
  x128a1: D('ATxmega128A1', 136 * K, 0x2000, 8 * K, 2 * K),
  x192c3: D('ATxmega192C3', 200 * K, 0x2000, 16 * K, 2 * K),
  x256a3: D('ATxmega256A3', 264 * K, 0x2000, 16 * K, 4 * K),
}

export function applyAvrDevice(target: TargetInfo, regions: MemoryRegion[]): void {
  const key = (target.device ?? '').toLowerCase().replace(/^atmega/, 'm').replace(/^attiny/, 'tn').replace(/^atxmega/, 'x')
  const dev = AVR_DEVICES[key]
  if (!dev) return
  target.device = dev.name
  const note = `Size of the ${dev.name} (datasheet); the linker script only states a family-wide limit.`
  for (const r of regions) {
    if (r.name === 'text' && r.origin === 0 && r.length !== dev.flash) {
      r.length = dev.flash
      r.note = note
    } else if (r.name === 'data' && r.origin >= 0x800000 && r.origin < 0x810000) {
      r.origin = 0x800000 + dev.ramStart
      r.length = dev.ram
      r.note = note
    } else if (r.name === 'eeprom' && r.origin === 0x810000 && r.length !== dev.eeprom) {
      r.length = dev.eeprom
      r.note = note
    }
  }
}
