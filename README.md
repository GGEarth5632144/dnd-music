# DND Music

แอป Desktop สำหรับ DM ที่เปิดเพลง, เสียงบรรยากาศ และ Sound Effect เข้าห้อง voice ของ Discord ผ่าน bot ของคุณเอง ฟรีและไม่จำกัดเวลา

A free Windows soundboard for tabletop game masters. It plays music, ambience and sound effects into a Discord voice channel through **your own bot**, with no time limit.

## ทำอะไรได้บ้าง

- **ฉาก (Scenes):** บันทึกชุด "เพลง + เสียงบรรยากาศ + ระดับเสียง" แล้วกดการ์ดเดียว (หรือปุ่มลัด) เพื่อสลับทั้งชุดพร้อม crossfade เช่น โรงเตี๊ยม → ป่า → ทอยลำดับต่อสู้ มีฉากตั้งต้นให้ 7 ฉาก
  - เลือกเพลงที่จะเล่นก่อนกี่เพลงก็ได้ แล้วเลือกว่าจบแล้วจะสุ่มต่อจาก playlist, เรียงตาม playlist, วนชุดนี้ หรือหยุด
  - ใส่รูปพื้นหลังให้การ์ดฉาก และตั้ง SFX สุ่ม (เช่น ฟ้าร้องทุก 20-60 วินาที)
- แบ่งเพลงเป็น tab ตามสถานที่ (Town, Shop, Tavern, Guild, Travel, Dungeon, Combat, Boss, Mystery, Rest) และสร้าง tab เองได้ ชื่อที่มากับแอปเป็นภาษาอังกฤษ เปลี่ยนชื่อเองได้
- เล่นทั้ง tab แบบสุ่ม เรียงลำดับ หรือวนเพลงเดียว พร้อม crossfade
- เปิดเสียงบรรยากาศ (ฝน ลม กองไฟ ถ้ำ) ซ้อนกันได้ไม่จำกัด และกด SFX ซ้อนทับเพลงได้หลายเสียง กดปุ่ม SFX ที่กำลังดังซ้ำเพื่อหยุด
- ตั้งให้ SFX เล่นซ้ำ N ครั้ง หรือวนจนกว่าจะกดหยุด พร้อมเว้นช่วงระหว่างรอบ
- แผงขวาสลับได้ระหว่างปุ่ม SFX กับปุ่ม ambience ทุกเสียง จัดเป็นกลุ่มของตัวเองได้ (กด + สร้างกลุ่ม ลากเพื่อเรียง) เสียงหนึ่งอยู่ได้กลุ่มเดียว กด + ในกลุ่มเพื่อเลือกเสียงเข้า และกดหัวใจเก็บเสียงที่ใช้บ่อยไว้ในรายการโปรด
- ปัดเพลงไปทางขวาเพื่อต่อคิว ปัดซ้ายเพื่อกด Favorite ใช้ได้ทั้งเมาส์ touchpad และจอสัมผัส หรือคลิกขวาเลือก "เล่นวนเพลงนี้"
- หน้าคิวแบบ Spotify: ดูเพลงที่จะเล่นต่อ ลากสลับลำดับ ข้าม หรือล้างคิว ปุ่มเล่นซ้ำมี 3 แบบ (ปิด, ทั้ง playlist, เพลงนี้) คิวหมดแล้วเพลงหยุด ไม่สุ่มเพลงให้เอง
- กดพักแล้วเพลงและ ambience ค่อยๆ เบาลงและหยุดที่ตำแหน่งเดิม ระหว่างพักยังกด SFX ได้
- กดหรือลากบนแถบเวลาเพื่อกรอเพลง (ลูกศรซ้ายขวาเลื่อนทีละ 5 วินาที)
- ลากทั้งโฟลเดอร์เข้าแอป แอปเดาชื่อ ประเภท tab และแท็กให้ ตรวจแก้ได้ก่อนนำเข้า
- ปุ่มลัด `1`-`9` ในแอป และปุ่มลัดจากโปรแกรมไหนก็ได้ (ตั้งเองได้ทุกปุ่ม ใช้กับ Stream Deck ได้)
- ปรับหน้าตาได้: ธีม สีหลัก ขนาด UI ความแน่น ตำแหน่งแผง SFX และลากขอบเพื่อปรับขนาดแผง SFX และแถบเล่นเพลง
- ฟังตัวอย่างในหูฟังของ DM ก่อนปล่อยให้ผู้เล่นได้ยิน
- ปักหน้าต่างไว้บนสุด สำหรับคนที่ใช้จอเดียว
- อัปเดตตัวเองอัตโนมัติจาก GitHub Releases (ติดตั้งตอนปิดแอปเท่านั้น)

## ติดตั้ง (สำหรับ DM)

1. ดาวน์โหลด `DND-Music-Setup-<version>.exe` จาก [Releases](https://github.com/GGEarth5632144/dnd-music/releases/latest)
2. เปิดไฟล์ ถ้า Windows ขึ้น "Windows protected your PC" ให้กด **More info** แล้ว **Run anyway** (แอปยังไม่ได้ซื้อ code signing certificate)
3. ทำตาม Setup Wizard ในแอป 4 ขั้น: สร้าง bot, วาง token, เชิญ bot เข้า server, ทดสอบเสียง

## ใช้งานทุก session

1. เปิดแอป (bot จะออนไลน์ทันที)
2. เข้าห้อง voice ใน Discord แล้วพิมพ์ `/join` หรือกด "เข้าห้องที่ฉันอยู่" ในแอป
3. กดการ์ดฉากด้านบนเพื่อสลับบรรยากาศ หรือเลือก tab แล้วกดเพลง, ambience หรือ SFX เอง
4. จบด้วย `/leave`, kick bot หรือปิดแอป

## ความปลอดภัยและข้อมูล

- Bot token ถูกเข้ารหัสด้วย Windows DPAPI (Electron `safeStorage`) และไม่ถูกเขียนลง log
- คำสั่ง `/join` และ `/leave` ใช้ได้เฉพาะเจ้าของ bot และ role ที่เลือกในหน้าตั้งค่า
- คลังเพลงเก็บที่ `%LOCALAPPDATA%\DND Music\Library` (ไม่ถูก OneDrive sync) ย้ายไปไดรฟ์อื่นได้ที่ ตั้งค่า > พื้นที่เก็บข้อมูล
- ทุกครั้งที่อัปเดตเวอร์ชัน แอปสำรอง playlist ฉาก ปุ่ม SFX และการตั้งค่าไว้ก่อน (เก็บ 5 ชุดล่าสุดที่ `%APPDATA%\DND Music\Backups`) กู้คืนหรือสำรองเองได้ที่ ตั้งค่า > พื้นที่เก็บข้อมูล
- ย้ายทั้งชุดไปเครื่องอื่นได้ด้วยไฟล์ `.dndmusic` (เลือกได้ว่าจะรวมไฟล์เพลงหรือไม่) token ของ bot ไม่ถูกใส่ลงในไฟล์
- ถ้าไฟล์ข้อมูลเสียบางส่วน แอปกู้รายการที่อ่านได้และเก็บไฟล์เดิมไว้ข้างๆ แทนการล้างทิ้ง
- แอปไม่เก็บสถิติการใช้งานและไม่มี server กลาง

## สำหรับนักพัฒนา

ต้องใช้ Node.js 22.12 ขึ้นไป บน Windows

```powershell
npm install
npm run dev          # เปิดแอปแบบ hot reload
npm test             # unit + integration tests (ใช้ ffmpeg จริง)
npm run typecheck
npm run dist         # สร้างตัวติดตั้งใน dist/
```

โครงสร้าง:

| Path | หน้าที่ |
|---|---|
| `src/main` | Electron main process: Discord bot, voice, audio mixer, library, IPC |
| `src/main/audio` | ffmpeg decoder, mixer (crossfade, layers, limiter), Opus stream |
| `src/preload` | bridge ที่อนุญาตเฉพาะ channel ที่กำหนด |
| `src/renderer` | React UI (shadcn/ui, Tailwind, Phosphor icons, Zustand, i18n ไทย/อังกฤษ) |
| `src/shared` | type และ zod schema ของ IPC ที่ใช้ร่วมกัน |
| `resources/default-library` | ชุดเสียงตั้งต้น + `manifest.json` + `CREDITS.md` |
| `scripts/build-pack.mjs` | สร้างชุดเสียงตั้งต้นใหม่ |

### ปล่อยเวอร์ชันใหม่

```powershell
npm version patch
git push --follow-tags
```

GitHub Actions จะ build ตัวติดตั้งและสร้าง **draft release** ให้ ทดสอบตัวติดตั้งจาก draft ก่อน แล้วกด Publish แอปของทุกคนจะอัปเดตเองตอนเปิดแอปครั้งถัดไป ห้ามสร้าง release อื่นที่ไม่ใช่ตัวแอปใน repo นี้ เพราะ auto-update อ่านจาก "latest release"

### เพิ่มเพลงเข้าชุดเสียงตั้งต้น

ใช้เฉพาะไฟล์ที่เป็น CC0 หรือ CC-BY (ตรวจ license ทีละไฟล์) วางไฟล์ต้นฉบับใน `scripts/.pack-src/` แล้วสร้าง `scripts/pack-sources.json`:

```json
[
  {
    "id": "builtin.music.tavern-jig",
    "src": "tavern-jig.mp3",
    "title": "Tavern Jig",
    "kind": "music",
    "tabs": ["builtin.tavern"],
    "license": "CC-BY-4.0",
    "author": "ชื่อผู้แต่ง",
    "sourceUrl": "https://..."
  }
]
```

จากนั้นเพิ่ม `PACK_VERSION` ใน `scripts/build-pack.mjs` แล้วรัน `npm run generate:pack` แอปจะเพิ่มเพลงใหม่ให้ผู้ใช้เดิมโดยไม่ทับสิ่งที่ผู้ใช้แก้ไว้

## License

MIT สำหรับ source code ส่วน FFmpeg ที่แนบมาเป็น GPLv3 และเสียงในชุดตั้งต้นดูได้ที่ `resources/default-library/CREDITS.md`
