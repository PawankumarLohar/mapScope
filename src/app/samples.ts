/**
 * Built-in example map files (real, publicly available maps; provenance in
 * samples/SOURCES.md). Contents are loaded lazily on demand.
 */
import type { FormatId } from '../core/index.ts'

export interface SampleInfo {
  /** Path below samples/ without extension, e.g. "gnu-ld/stm32h723-lwip-udp-echo". */
  id: string
  title: string
  device: string
  /** Architecture family shown as a chip. */
  arch: string
  toolchain: string
  format: FormatId
  bytes: number
  repo: string
  license: string
  blurb?: string
  /** Shown in the landing-page gallery. */
  featured?: boolean
}

export const SAMPLES: SampleInfo[] = [
  // ── GNU ld ────────────────────────────────────────────────────────────────
  { id: 'gnu-ld/stm32h723-lwip-udp-echo', title: 'LwIP UDP echo server', device: 'STM32H723ZG', arch: 'Arm Cortex-M7', toolchain: 'GNU ld · arm-none-eabi-gcc 15.3', format: 'gnu-ld', bytes: 2249549, repo: 'gabor-budai/GCCMapAnalyzer', license: 'MIT', blurb: 'Ethernet stack in ITCM, AXI SRAM and D2 SRAM, heap and stack reserved by the linker script.', featured: true },
  { id: 'gnu-ld/stm32f407-blinky-gnu-ld-2.47', title: 'Blinky', device: 'STM32F407', arch: 'Arm Cortex-M4', toolchain: 'GNU ld 2.47', format: 'gnu-ld', bytes: 21543, repo: 'theluckystrike/linker-map-viewer-vscode', license: 'MIT', blurb: 'A minimal bare-metal application with CCM RAM and a no-init section.' },
  { id: 'gnu-ld/esp32c3-riscv-idf-hello-world-cref', title: 'ESP-IDF hello world', device: 'ESP32-C3', arch: 'RISC-V', toolchain: 'GNU ld · riscv32-esp-elf', format: 'gnu-ld', bytes: 1642128, repo: 'espressif/esp-idf', license: 'Apache-2.0', blurb: 'IRAM, DRAM and memory-mapped flash (IROM/DROM) of a RISC-V Wi-Fi SoC.', featured: true },
  { id: 'gnu-ld/esp32-xtensa-idf-unit-test-app', title: 'ESP-IDF unit-test app', device: 'ESP32', arch: 'Xtensa LX6', toolchain: 'GNU ld · xtensa-esp32-elf', format: 'gnu-ld', bytes: 2328735, repo: 'espressif/esp-idf', license: 'Apache-2.0' },
  { id: 'gnu-ld/atmega328p-xmini-asf-avr-gcc-4.8.1', title: 'External interrupt & timer driver', device: 'ATmega328P', arch: 'AVR', toolchain: 'GNU ld · avr-gcc 4.8.1', format: 'gnu-ld', bytes: 44196, repo: 'MicrochipTech/avrfreaks-projects', license: 'Apache-2.0', blurb: 'The classic Arduino-class 8-bit AVR: flash, SRAM and EEPROM.', featured: true },
  { id: 'gnu-ld/atxmega192c3-can-bootloader-avr-gcc-5.4.0', title: 'CAN bootloader (AES)', device: 'ATxmega192C3', arch: 'AVR', toolchain: 'GNU ld · avr-gcc 5.4.0', format: 'gnu-ld', bytes: 38514, repo: 'MicrochipTech/avrfreaks-projects', license: 'Apache-2.0' },
  { id: 'gnu-ld/msp430f5529-firmware-msp430-gcc-6.4.0', title: 'Device firmware', device: 'MSP430F5529', arch: 'MSP430', toolchain: 'GNU ld · msp430-elf-gcc 6.4', format: 'gnu-ld', bytes: 400356, repo: 'ebs-universe/fpv-gcc', license: 'GPL-3.0' },
  { id: 'gnu-ld/x86-64-vim-static-lto', title: 'Vim (static, LTO)', device: 'x86-64 Linux', arch: 'x86-64', toolchain: 'GNU ld', format: 'gnu-ld', bytes: 1841262, repo: 'Decompollaborate/mapfile_parser', license: 'MIT', blurb: 'Not embedded — a large desktop binary as a stress test.' },
  // ── LLVM lld ──────────────────────────────────────────────────────────────
  { id: 'lld/stm32f407-blinky-lld-23', title: 'Blinky (LLVM)', device: 'STM32F407', arch: 'Arm Cortex-M4', toolchain: 'LLVM lld 23', format: 'lld', bytes: 14897, repo: 'theluckystrike/linker-map-viewer-vscode', license: 'MIT' },
  { id: 'lld/stm32-rust-cortexm-rust-lld', title: 'Embedded Rust application', device: 'STM32', arch: 'Arm Cortex-M', toolchain: 'rust-lld', format: 'lld', bytes: 9174, repo: 'theluckystrike/linker-map-viewer-vscode', license: 'MIT', blurb: 'A cortex-m-rt binary linked by rust-lld.', featured: true },
  { id: 'lld/cortex-m3-sensor-monitor-lld-21-cref', title: 'Sensor monitor', device: 'Cortex-M3 MCU', arch: 'Arm Cortex-M3', toolchain: 'LLVM lld 21', format: 'lld', bytes: 14924, repo: 'rustypig91/snout-firmware-explorer', license: 'Apache-2.0' },
  { id: 'lld/n64-mips-drmario64-us.lld', title: 'Dr. Mario 64 (decomp)', device: 'Nintendo 64', arch: 'MIPS', toolchain: 'LLVM lld', format: 'lld', bytes: 403589, repo: 'Decompollaborate/mapfile_parser', license: 'MIT' },
  // ── Microchip XC16 / XC32 (GNU based) ────────────────────────────────────
  { id: 'microchip-gnu/xc32-v1.43b-pic32mx370f512l-basys-user-demo', title: 'Basys MX3 user demo', device: 'PIC32MX370F512L', arch: 'PIC32 · MIPS32', toolchain: 'MPLAB XC32 v1.43', format: 'gnu-ld', bytes: 203561, repo: 'Digilent/Basys-MX3-library', license: 'MIT', blurb: 'kseg0/kseg1 program and data memory of a 32-bit PIC.', featured: true },
  { id: 'microchip-gnu/xc32-v1.31-pic32mx370f512l-basys-basicio', title: 'Basys MX3 basic I/O', device: 'PIC32MX370F512L', arch: 'PIC32 · MIPS32', toolchain: 'MPLAB XC32 v1.31', format: 'gnu-ld', bytes: 153078, repo: 'Digilent/Basys-MX3-library', license: 'MIT' },
  { id: 'microchip-gnu/xc16-v1.24-dspic33ep256gm306-ev15-ecu', title: 'Electric-vehicle ECU', device: 'dsPIC33EP256GM306', arch: 'dsPIC33', toolchain: 'MPLAB XC16 v1.24', format: 'gnu-ld', bytes: 257392, repo: 'uazipsev/EV15', license: 'MIT', blurb: 'Harvard architecture: program memory counted in 24-bit words.', featured: true },
  { id: 'microchip-gnu/xc16-v1.33-dspic30f6014a-epuck-demo', title: 'e-puck robot demo', device: 'dsPIC30F6014A', arch: 'dsPIC30', toolchain: 'MPLAB XC16 v1.33', format: 'gnu-ld', bytes: 255759, repo: 'verlab/espuck_driver', license: 'GPL-3.0' },
  { id: 'microchip-gnu/xc16-coff-dspic30f6014a-epuck-demo', title: 'e-puck robot demo (COFF)', device: 'dsPIC30F6014A', arch: 'dsPIC30', toolchain: 'MPLAB C30 (COFF)', format: 'gnu-ld', bytes: 226440, repo: 'verlab/espuck_driver', license: 'GPL-3.0' },
  // ── Arm Compiler / Keil MDK ───────────────────────────────────────────────
  { id: 'armlink/stm32f103-adc-polling-armcc-5.05', title: 'ADC polling', device: 'STM32F103', arch: 'Arm Cortex-M3', toolchain: 'Keil MDK · armcc 5.05', format: 'armlink', bytes: 79703, repo: 'yohanes-erwin/stm32f103-keil', license: 'MIT', blurb: 'The "Blue Pill" MCU built with Keil µVision: load and execution regions.', featured: true },
  { id: 'armlink/stm32l073-pressure-armclang-6.22', title: 'Pressure regulation', device: 'STM32L073', arch: 'Arm Cortex-M0+', toolchain: 'Arm Compiler 6.22', format: 'armlink', bytes: 358853, repo: 'Torchikaii/Pressure-regulation', license: 'MIT' },
  { id: 'armlink/py32f0-adc-uart-armclang-6.21', title: 'ADC → UART', device: 'Puya PY32F0', arch: 'Arm Cortex-M0+', toolchain: 'Arm Compiler 6.21', format: 'armlink', bytes: 243364, repo: 'AllTradesZach/PY32-Examples', license: 'BSD-3-Clause' },
  { id: 'armlink/stm32-foc-mini-board-armcc-5.06', title: 'FOC motor controller', device: 'STM32F1', arch: 'Arm Cortex-M3', toolchain: 'Keil MDK · armcc 5.06', format: 'armlink', bytes: 260752, repo: 'W3042578/FOC_Mini_Board', license: 'Apache-2.0' },
  { id: 'armlink/mk20-teensy-galileo-hand-armcc-5.06', title: 'Galileo bionic hand', device: 'NXP Kinetis MK20', arch: 'Arm Cortex-M4', toolchain: 'Keil MDK · armcc 5.06', format: 'armlink', bytes: 75489, repo: 'julioefajardo/GalileoHand_TeensyKeil', license: 'MIT' },
  { id: 'armlink/nrf51422-ble-app-uart-armcc-5.05', title: 'BLE UART service', device: 'nRF51422 + S110', arch: 'Arm Cortex-M0', toolchain: 'Keil MDK · armcc 5.05', format: 'armlink', bytes: 110777, repo: 'inamuj/ble_app_uart', license: 'Nordic (BSD-style)' },
  { id: 'armlink/stm32-contiki-armlink-5.03', title: 'Contiki OS port', device: 'STM32F10x', arch: 'Arm Cortex-M3', toolchain: 'ARM Linker 5.03', format: 'armlink', bytes: 125777, repo: 'ehigh2014/contiki_stm32_keil', license: 'BSD-3-Clause' },
  // ── IAR ───────────────────────────────────────────────────────────────────
  { id: 'iar/stm32h7-ws2812b-iar-9.10', title: 'WS2812B LED driver', device: 'STM32H743', arch: 'Arm Cortex-M7', toolchain: 'IAR EWARM 9.10', format: 'iar', bytes: 34452, repo: 'nicokorn/STM32H7XX_WS2812B', license: 'MIT', blurb: 'IAR ILINK placement summary with blocks for CSTACK and HEAP.', featured: true },
  { id: 'iar/stm32f1-ws2812b-iar-9.10', title: 'WS2812B LED driver', device: 'STM32F1', arch: 'Arm Cortex-M3', toolchain: 'IAR EWARM 9.10', format: 'iar', bytes: 20834, repo: 'nicokorn/STM32F1XX_WS2812B', license: 'MIT' },
  { id: 'iar/rh850-baremetal-iar-3.20', title: 'Bare-metal application', device: 'Renesas RH850', arch: 'RH850', toolchain: 'IAR EW for RH850 3.20', format: 'iar', bytes: 18293, repo: 'Postman000/baremetal-rh850-iar', license: 'Apache-2.0', blurb: 'An automotive MCU with a multi-region memory layout.', featured: true },
  { id: 'iar/renesas-rx-iar-4.14', title: 'Application firmware', device: 'Renesas RX', arch: 'Renesas RX', toolchain: 'IAR EW for RX 4.14', format: 'iar', bytes: 60847, repo: 'igor-marinescu/mapalizer', license: 'GPL-3.0' },
  // ── TI ────────────────────────────────────────────────────────────────────
  { id: 'ti/msp430-stirbar-ti-4.3.3', title: 'Temperature-sensing stir bar', device: 'MSP430', arch: 'MSP430', toolchain: 'TI MSP430 linker 4.3', format: 'ti', bytes: 13284, repo: 'benkrasnow/Temperature_sensing_stirbar', license: 'MIT', blurb: 'Ultra-low-power 16-bit MCU on an RFID tag.', featured: true },
  { id: 'ti/c2000-praqma-demo', title: 'C2000 demo', device: 'TMS320C28x', arch: 'TI C2000', toolchain: 'TI C2000 linker 6.1', format: 'ti', bytes: 13478, repo: 'jenkinsci/memory-map-plugin', license: 'MIT', blurb: 'A DSP with separate program and data pages addressed in 16-bit words.', featured: true },
  { id: 'ti/tm4c-ecu1-ti-arm-16.9.4', title: 'CAN communication stack ECU', device: 'TM4C123', arch: 'Arm Cortex-M4F', toolchain: 'TI ARM linker 16.9', format: 'ti', bytes: 96563, repo: 'asusar/communication-stack', license: 'Apache-2.0' },
  { id: 'ti/iwr1642-mmwave-mss-ti-arm-16.9.6', title: 'mmWave demo (MSS)', device: 'IWR1642', arch: 'Arm Cortex-R4F', toolchain: 'TI ARM linker 16.9', format: 'ti', bytes: 269128, repo: 'vilari-mickopf/mmwave-gesture-recognition', license: 'MIT' },
  { id: 'ti/iwr1642-mmwave-dss-c6000-8.1.3', title: 'mmWave demo (DSS)', device: 'IWR1642', arch: 'TI C6000 DSP', toolchain: 'TI C6000 linker 8.1', format: 'ti', bytes: 300963, repo: 'vilari-mickopf/mmwave-gesture-recognition', license: 'MIT' },
  { id: 'ti/am273x-gtrack-mss-tiarmclang-2.1.2', title: 'Group tracker (MSS)', device: 'AM273x', arch: 'Arm Cortex-R5F', toolchain: 'TI Arm Clang 2.1', format: 'ti', bytes: 115776, repo: 'gaoweifan/pyRadar', license: 'MIT' },
  // ── Microchip XC8 (PIC) ───────────────────────────────────────────────────
  { id: 'xc8/pic16f877a-flexlcd-demo-xc8-3.10', title: 'Flex LCD demo', device: 'PIC16F877A', arch: 'PIC16', toolchain: 'MPLAB XC8 3.10', format: 'xc8', bytes: 22580, repo: 'geekfactory/LCD', license: 'LGPL-3.0', blurb: 'An 8-bit PIC with banked RAM and a hardware call stack.', featured: true },
  { id: 'xc8/pic18f25k50-rpicsim-test-xc8-1.32', title: 'Simulator test firmware', device: 'PIC18F25K50', arch: 'PIC18', toolchain: 'MPLAB XC8 1.32', format: 'xc8', bytes: 20423, repo: 'pololu/rpicsim', license: 'MIT' },
  { id: 'xc8/pic16f1825-i2c-slave-xc8-1.41', title: 'I²C slave sensor node', device: 'PIC16F1825', arch: 'PIC16', toolchain: 'MPLAB XC8 1.41', format: 'xc8', bytes: 161786, repo: 'araobp/sensor-network', license: 'GPL-3.0' },
  // ── Other vendors ─────────────────────────────────────────────────────────
  { id: 'sdcc/mc68hc908qt2-timer-sdcc', title: 'Timer demo', device: 'MC68HC908QT2', arch: 'HC08', toolchain: 'SDCC · ASxxxx linker', format: 'sdcc', bytes: 12509, repo: 'xiaolaba/HC08_Timer_SDCC', license: 'GPL-3.0', blurb: 'Small Device C Compiler output for a tiny 8-bit Freescale MCU.' },
  { id: 'codewarrior/hcs12-freertos-small-softec', title: 'FreeRTOS demo', device: 'MC9S12', arch: 'HCS12', toolchain: 'CodeWarrior SmartLinker', format: 'codewarrior', bytes: 129511, repo: 'FreeRTOS/FreeRTOS', license: 'MIT', blurb: 'The official FreeRTOS port for the 16-bit Freescale HCS12.' },
]

/** Samples bundled into the single-file build (kept small). */
const SINGLE_BUILD = new Set([
  'gnu-ld/stm32f407-blinky-gnu-ld-2.47',
  'gnu-ld/atmega328p-xmini-asf-avr-gcc-4.8.1',
  'lld/stm32-rust-cortexm-rust-lld',
  'armlink/stm32f103-adc-polling-armcc-5.05',
  'iar/stm32h7-ws2812b-iar-9.10',
  'ti/msp430-stirbar-ti-4.3.3',
  'ti/c2000-praqma-demo',
  'xc8/pic16f877a-flexlcd-demo-xc8-3.10',
])

type Loader = () => Promise<string>

const LOADERS: Record<string, Loader> =
  import.meta.env.MODE === 'single'
    ? (import.meta.glob(
        [
          '/samples/gnu-ld/stm32f407-blinky-gnu-ld-2.47.map',
          '/samples/gnu-ld/atmega328p-xmini-asf-avr-gcc-4.8.1.map',
          '/samples/lld/stm32-rust-cortexm-rust-lld.map',
          '/samples/armlink/stm32f103-adc-polling-armcc-5.05.map',
          '/samples/iar/stm32h7-ws2812b-iar-9.10.map',
          '/samples/ti/msp430-stirbar-ti-4.3.3.map',
          '/samples/ti/c2000-praqma-demo.map',
          '/samples/xc8/pic16f877a-flexlcd-demo-xc8-3.10.map',
        ],
        { query: '?raw', import: 'default' },
      ) as Record<string, Loader>)
    : (import.meta.glob('/samples/**/*.map', { query: '?raw', import: 'default' }) as Record<string, Loader>)

/** Samples whose contents are available in this build. */
export const AVAILABLE_SAMPLES: SampleInfo[] = SAMPLES.filter((s) => `/samples/${s.id}.map` in LOADERS)

export const FEATURED_SAMPLES: SampleInfo[] = (() => {
  const featured = AVAILABLE_SAMPLES.filter((s) => s.featured)
  return featured.length >= 4 ? featured : AVAILABLE_SAMPLES.filter((s) => SINGLE_BUILD.has(s.id))
})()

export function sampleFileName(s: SampleInfo): string {
  return `${s.id.split('/').pop()}.map`
}

export function sourceUrl(s: SampleInfo): string {
  return `https://github.com/${s.repo}`
}

export async function loadSample(s: SampleInfo): Promise<string> {
  const load = LOADERS[`/samples/${s.id}.map`]
  if (!load) throw new Error(`Example "${s.title}" is not included in this build.`)
  return load()
}
