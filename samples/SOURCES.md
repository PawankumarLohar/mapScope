# Sample map files — provenance

Every file in this folder is a real linker map file published in a public
repository. Files are byte-for-byte copies of the upstream file at the commit
listed (raw URL = `https://raw.githubusercontent.com/<repo>/<commit>/<path>`).
They are redistributed under the license of the repository they came from
(listed per file). Do not edit them: tests assert values derived from them.

| File | Toolchain | Target | Source (repo @ commit : path) | License |
|---|---|---|---|---|
| **gnu-ld/** | | | | |
| `stm32h723-lwip-udp-echo.map` | GNU ld (arm-none-eabi-gcc 15.3.1) | STM32H723ZG, Cortex-M7 | gabor-budai/GCCMapAnalyzer @ 8a9031b4 : `LwIP_UDP_Echo_Server.map` | MIT |
| `stm32f407-blinky-gnu-ld-2.47.map` | GNU ld 2.47 | STM32F407, Cortex-M4 | theluckystrike/linker-map-viewer-vscode @ eb61b260 : `samples/stm32f4-blinky.map` | MIT |
| `esp32-xtensa-idf-unit-test-app.map` | GNU ld (xtensa-esp32-elf, ESP-IDF) | ESP32, Xtensa LX6 | espressif/esp-idf @ 7f5ecbe5 : `tools/test_idf_size/app.map` | Apache-2.0 |
| `esp32c3-riscv-idf-hello-world-cref.map` | GNU ld (riscv32-esp-elf, ESP-IDF) | ESP32-C3, RISC-V | espressif/esp-idf @ 7f5ecbe5 : `tools/test_idf_size/app_esp32c3.map` | Apache-2.0 |
| `atmega328p-xmini-asf-avr-gcc-4.8.1.map` | GNU ld (avr-gcc 4.8.1) | ATmega328P, AVR | MicrochipTech/avrfreaks-projects @ 9e6bc971 : `projects/atmega328p-asf-external-interrupt-and-timer-driver/ATmega328P_Xmini_Test_ASF_1.1/Debug/ATmega328P_Xmini_Test_ASF.map` | Apache-2.0 |
| `atxmega192c3-can-bootloader-avr-gcc-5.4.0.map` | GNU ld (avr-gcc 5.4.0) | ATxmega192C3, AVR | MicrochipTech/avrfreaks-projects @ 9e6bc971 : `projects/mme-boot-complete-can-bus-mcp2515-xmega-bootloader-aes-and-software-encrypt-update/mme_boot-20180224/bootloader/Debug/mme_boot.map` | Apache-2.0 |
| `msp430f5529-firmware-msp430-gcc-6.4.0.map` | GNU ld (msp430-elf-gcc 6.4.0) | MSP430F5529 | ebs-universe/fpv-gcc @ 62a81aca : `tests/maps/example.msp430-elf.0.map` | GPL-3.0 |
| `x86-64-vim-static-lto.map` | GNU ld (x86-64, LTO) | x86-64 Linux (non-embedded stress test) | Decompollaborate/mapfile_parser @ b12e4963 : `tests/maps/gnuld/misc/vim.map` | MIT |
| **lld/** | | | | |
| `stm32f407-blinky-lld-23.map` | LLVM lld 23 | STM32F407, Cortex-M4 | theluckystrike/linker-map-viewer-vscode @ eb61b260 : `test/fixtures/lld-cortexm.map` | MIT |
| `stm32-rust-cortexm-rust-lld.map` | rust-lld | STM32, Cortex-M (Rust) | theluckystrike/linker-map-viewer-vscode @ eb61b260 : `test/fixtures/rust-cortexm.map` | MIT |
| `cortex-m3-sensor-monitor-lld-21-cref.map` | LLVM lld 21 (with cross reference) | Cortex-M3 | rustypig91/snout-firmware-explorer @ 0391adc4 : `fixtures/build/llvm/cortex-m.map` | Apache-2.0 |
| `n64-mips-drmario64-us.lld.map` | LLVM lld | Nintendo 64, MIPS VR4300 | Decompollaborate/mapfile_parser @ b12e4963 : `tests/maps/ld.lld/n64/drmario64.us.lld.map` | MIT |
| **microchip-gnu/** (XC16 / XC32, GNU-ld based) | | | | |
| `xc16-v1.24-dspic33ep256gm306-ev15-ecu.map` | MPLAB XC16 v1.24 | dsPIC33EP256GM306 | uazipsev/EV15 @ 39391424 : `ECU.X/dist/default/production/ECU.X.production.map` | MIT |
| `xc16-v1.33-dspic30f6014a-epuck-demo.map` | MPLAB XC16 v1.33 | dsPIC30F6014A (e-puck) | verlab/espuck_driver @ 26fb8e39 : `epuck_firmware/program/DemoGCtronic-complete/demoGCtronic.X/dist/default/production/demoGCtronic.X.production.map` | GPL-3.0 |
| `xc16-coff-dspic30f6014a-epuck-demo.map` | MPLAB C30 / XC16 (COFF) | dsPIC30F6014A (e-puck) | verlab/espuck_driver @ 26fb8e39 : `epuck_firmware/program/DemoGCtronic-complete/demoGCtronic.map` | GPL-3.0 |
| `xc32-v1.31-pic32mx370f512l-basys-basicio.map` | MPLAB XC32 v1.31 | PIC32MX370F512L (Basys MX3) | Digilent/Basys-MX3-library @ bc391936 : `Demos/BasicIODemo.X/dist/default/production/BasicIODemo.X.production.map` | MIT |
| `xc32-v1.43b-pic32mx370f512l-basys-user-demo.map` | MPLAB XC32 v1.43b | PIC32MX370F512L (Basys MX3) | Digilent/Basys-MX3-library @ bc391936 : `Demos/BasysMX3_User_Demo.X/dist/default/production/BasysMX3_User_Demo.X.production.map` | MIT |
| **armlink/** (Keil MDK / Arm Compiler) | | | | |
| `stm32f103-adc-polling-armcc-5.05.map` | Arm Compiler 5.05 armlink | STM32F103, Cortex-M3 | yohanes-erwin/stm32f103-keil @ a8b03989 : `adc-polling/Listings/adc-polling.map` | MIT |
| `stm32-foc-mini-board-armcc-5.06.map` | Arm Compiler 5.06u7 armlink | STM32F1, Cortex-M3 | W3042578/FOC_Mini_Board @ 9492f4ce : `MDK-ARM/FOC_Mini_Board/FOC_Mini_Board.map` | Apache-2.0 |
| `mk20-teensy-galileo-hand-armcc-5.06.map` | Arm Compiler 5.06u2 armlink | NXP Kinetis MK20 (Teensy 3.x), Cortex-M4 | julioefajardo/GalileoHand_TeensyKeil @ b6bf18b7 : `GalileoHand_TeensyKeil/Listings/GalileoHand_TeensyKeil.map` | MIT |
| `nrf51422-ble-app-uart-armcc-5.05.map` | Arm Compiler 5.05 armlink | nRF51422 + S110, Cortex-M0 | inamuj/ble_app_uart @ 109b7db4 : `pca10028/arm5/_build/nrf51422_xxac_s110.map` | Nordic SDK license (BSD-style) |
| `stm32-contiki-armlink-5.03.map` | ARM Linker 5.03 (old header style) | STM32F10x, Cortex-M3 | ehigh2014/contiki_stm32_keil @ 6246e8ed : `platform/stm32/stm32_contiki.map` | BSD-3-Clause |
| `py32f0-adc-uart-armclang-6.21.map` | Arm Compiler for Embedded 6.21 armlink | Puya PY32F0, Cortex-M0+ | AllTradesZach/PY32-Examples @ bea589d4 : `PY32_Test_ADC_UART/Listings/PY32_Test_ADC_UART.map` | BSD-3-Clause |
| `stm32l073-pressure-armclang-6.22.map` | Arm Compiler for Embedded 6.22 armlink | STM32L073, Cortex-M0+ | Torchikaii/Pressure-regulation @ 2093dd17 : `MDK-ARM/STM32L073_KAMAMI_BOARD/STM32L073_KAMAMI_BOARD.map` | MIT |
| **iar/** (IAR ILINK) | | | | |
| `stm32h7-ws2812b-iar-9.10.map` | IAR ELF Linker 9.10 for ARM | STM32H743, Cortex-M7 | nicokorn/STM32H7XX_WS2812B @ 4aa0901b : `EWARM/STM32H7XX_WS2812B/List/STM32H7XX_WS2812B.map` | MIT |
| `stm32f1-ws2812b-iar-9.10.map` | IAR ELF Linker 9.10 for ARM | STM32F1, Cortex-M3 | nicokorn/STM32F1XX_WS2812B @ fa76bd28 : `EWARM/WS2812B/List/WS2812B.map` | MIT |
| `rh850-baremetal-iar-3.20.map` | IAR ELF Linker 3.20 for RH850 | Renesas RH850 | Postman000/baremetal-rh850-iar @ 7187cd8c : `Debug/List/baremetal.map` | Apache-2.0 |
| `renesas-rx-iar-4.14.map` | IAR ELF Linker 4.14 for Renesas RX | Renesas RX | igor-marinescu/mapalizer @ 038f58ad : `map_examples/iar_4_14_1.map` | GPL-3.0 |
| **ti/** (TI linker: armcl / tiarmclang / cl6x / cl430 / cl2000) | | | | |
| `tm4c-ecu1-ti-arm-16.9.4.map` | TI ARM Linker 16.9.4 | TM4C123, Cortex-M4F | asusar/communication-stack @ 2e126df8 : `Integration/ECUone1_finalintegration/Debug/ECUone1_finalintegration.map` | Apache-2.0 |
| `iwr1642-mmwave-mss-ti-arm-16.9.6.map` | TI ARM Linker 16.9.6 | IWR1642 MSS, Cortex-R4F | vilari-mickopf/mmwave-gesture-recognition @ 07a1ec86 : `firmware/xwr16xx_mmw_demo_mss.map` | MIT |
| `iwr1642-mmwave-dss-c6000-8.1.3.map` | TMS320C6x Linker 8.1.3 | IWR1642 DSS, C674x DSP | vilari-mickopf/mmwave-gesture-recognition @ 07a1ec86 : `firmware/xwr16xx_mmw_demo_dss.map` | MIT |
| `am273x-gtrack-mss-tiarmclang-2.1.2.map` | TI ARM Clang Linker 2.1.2 | AM273x MSS, Cortex-R5F | gaoweifan/pyRadar @ 849ff652 : `gtrack/test/usecases/mss/am273x_gtrack2D_usecase_mss.map` | MIT |
| `msp430-stirbar-ti-4.3.3.map` | MSP430 Linker 4.3.3 | MSP430 | benkrasnow/Temperature_sensing_stirbar @ 4181c29e : `firmware on RFID tag/TempBar-tag/Debug/MSP430TestCodeExamples.map` | MIT |
| `c2000-praqma-demo.map` | TMS320C2000 Linker 6.1.0 | C2000 DSP (16-bit words) | jenkinsci/memory-map-plugin @ 24260ca0 : `src/main/resources/net/praqma/jenkins/ti/TexasInstrumentsMapFile.txt` | MIT |
| **xc8/** (MPLAB XC8 for PIC) | | | | |
| `pic18f25k50-rpicsim-test-xc8-1.32.map` | MPLAB XC8 1.32 | PIC18F25K50 | pololu/rpicsim @ 6ad18f0f : `spec/firmware/xc8/dist/TestXC8.map` | MIT |
| `pic16f1825-i2c-slave-xc8-1.41.map` | MPLAB XC8 1.41 | PIC16F1825 | araobp/sensor-network @ e2da3318 : `blocks/pic16f1825/i2c_slave_position.X/dist/default/production/i2c_slave_position.X.production.map` | GPL-3.0 |
| `pic16f877a-flexlcd-demo-xc8-3.10.map` | MPLAB XC8 3.10 | PIC16F877A | geekfactory/LCD @ 7bf4c87e : `examples/PIC/flexlcd-demo-PIC16.X/dist/default/production/flexlcd-demo-PIC16.X.production.map` | LGPL-3.0 |
| **sdcc/** (SDCC / ASxxxx linker) | | | | |
| `mc68hc908qt2-timer-sdcc.map` | SDCC sdld (ASxxxx Linker 3.00) | Freescale MC68HC908QT2 (HC08) | xiaolaba/HC08_Timer_SDCC @ d4a557c7 : `qt2_timer.map` | GPL-3.0 |
| **codewarrior/** (Freescale/NXP CodeWarrior SmartLinker) | | | | |
| `hcs12-freertos-small-softec.map` | CodeWarrior HC12 SmartLinker | Freescale HCS12 (MC9S12) | FreeRTOS/FreeRTOS @ 881f542f : `FreeRTOS/Demo/HCS12_CodeWarrior_small/bin/SofTec.map` | MIT |

Full commit hashes: gabor-budai/GCCMapAnalyzer 8a9031b4dff13edcdf77b6c244f5bab3c6c0b1c2;
theluckystrike/linker-map-viewer-vscode eb61b260f8f62ce7ebcda0f81f3af4a9c0895d82;
espressif/esp-idf 7f5ecbe533b2666df6b10658a023b5f637320696;
MicrochipTech/avrfreaks-projects 9e6bc971411a2d69374012572b3b6144f2f3f7f2;
ebs-universe/fpv-gcc 62a81aca6ec3c64777fd2932062abf83baed1700;
Decompollaborate/mapfile_parser b12e496381db82450977b66e8c1abd62804f6784;
rustypig91/snout-firmware-explorer 0391adc4f4822baaf626a3375395b16942d6f0a9;
uazipsev/EV15 39391424cb42ee39bacd893673be4e36b8d30b9f;
verlab/espuck_driver 26fb8e394f0603e7016722968f64a250ca9f8e81;
Digilent/Basys-MX3-library bc3919364b26ca53cf2bcfb1904494ce5fc75ebd;
yohanes-erwin/stm32f103-keil a8b0398992e4d064d3b98b1afa844ffed9710817;
W3042578/FOC_Mini_Board 9492f4ced2cf98e58fa74fc7af85c1627f249dc2;
julioefajardo/GalileoHand_TeensyKeil b6bf18b76a20500f7e6b539d9a327cf260cb941a;
inamuj/ble_app_uart 109b7db46790d49e8680fcbb9fa6c88ed093160f;
ehigh2014/contiki_stm32_keil 6246e8ed609fb5fc465bc734312edd2152867a48;
AllTradesZach/PY32-Examples bea589d4c0ec5b5c7a18d53b6d0bc7df27b3cddf;
Torchikaii/Pressure-regulation 2093dd1790c20dbc831bcc0aa43571f0582fde90;
nicokorn/STM32H7XX_WS2812B 4aa0901b856435ed96e3884402945a781c6c7b3b;
nicokorn/STM32F1XX_WS2812B fa76bd28d1ebeb33afe8ddc0705c906a407154cf;
Postman000/baremetal-rh850-iar 7187cd8c47d80c59a06bd4b106de27e07bf4e458;
igor-marinescu/mapalizer 038f58ada34d52662cc835d053666b3300357b3f;
asusar/communication-stack 2e126df8fee16b6ca56e62feac1ede19615dcf29;
vilari-mickopf/mmwave-gesture-recognition 07a1ec868361a53fff92e47ca4d52b40804216bb;
gaoweifan/pyRadar 849ff652301dd15e5f33fb048c455b386b329203;
benkrasnow/Temperature_sensing_stirbar 4181c29e47616e65a16e385513fa036e6d9f0443;
jenkinsci/memory-map-plugin 24260ca0334bb4657abf44b34b0700ffafdf2914;
pololu/rpicsim 6ad18f0f716775cbd7cfc25ff5fc4f9ae0abcc5f;
araobp/sensor-network e2da3318bc51a030ee0a196f111e4ae9b25fbc28;
geekfactory/LCD 7bf4c87ef602414e10ecf90b473cd782a428d9bf;
xiaolaba/HC08_Timer_SDCC d4a557c7b0e49568fba2604161b3e46f5f4c52c0;
FreeRTOS/FreeRTOS 881f542f23a85141254a73b3326a66e24dfbcd31.

Ground truth published next to some fixtures (`*.memusage.txt` in the upstream repo, linker `--print-memory-usage` format):

- `stm32f407-blinky-gnu-ld-2.47.map`: FLASH 2760 B / 512 KB, RAM 23184 B / 128 KB, CCMRAM 4 KB / 64 KB.
- `stm32f407-blinky-lld-23.map`: FLASH 2768 B / 512 KB, RAM 23184 B / 128 KB, CCMRAM 4 KB / 64 KB.
