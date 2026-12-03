# nio-perov-server — CLAUDE.md

NestJS 11 REST API ของ NIO-PEROV (ภาพรวมระบบ + schema DB ดู `../CLAUDE.md`)

## คำสั่ง

```bash
npm run dev            # nest start --watch (port จาก PORT=4200)
npm run build          # -> dist/  (start:prod = node dist/src/main.js)
npm run lint           # eslint --fix  (แก้ไฟล์ให้เลย)
npm run format         # prettier
npm test               # jest unit (*.spec.ts) เช่น src/modules/data/clean_data/clean-data.spec.ts
npm run test:e2e       # test/jest-e2e.json
npm run clean:data -- <file.xlsx|folder>... [--out dir] [--until step] [--steps]   # รัน clean pipeline แบบ CLI
```
- Swagger: `http://localhost:4200/docs` (Bearer scheme ชื่อ `access-token`)
- Global prefix `v1` (`API_PREFIX`) — ยกเว้น `health`, `ping`, `auth/google`, `auth/google/callback` (ต้องตรง redirect URI ใน Google Console)
- ValidationPipe: `transform: true, whitelist: true` → field ที่ไม่มีใน DTO ถูกตัดทิ้งเงียบๆ
- body limit 100mb, CORS เปิดหมด

## โครงสร้าง `src/`

```
main.ts                 bootstrap, prefix, ValidationPipe, Swagger
app.module.ts           รวมทุก module, TypeORM config, AuthMiddleware, APP_GUARD=AccessGuard, NUMERIC parser
common/
  config/minio.config.ts      getter อ่าน env ตอนเรียก (ห้ามอ่านตอน import — .env ยังไม่โหลด)
  decorators/access.decorator.ts   @Access(resource, action)
  decorators/bigint-id.decorator.ts  @IsBigIntId() สำหรับ DTO field ที่เป็น BIGINT id
  guard/access.guard.ts        global guard เช็ค user.access[resource][action]
  guard/minio-enabled.guard.ts 503 เมื่อ USE_MINIO=false
  middleware/auth.middleware.ts  verify JWT → req.user, req.req_from
  pipes/parse-bigint.pipe.ts   validate :id ที่เป็น BIGINT (คืนเป็น string)
  utils/pg-error.util.ts       toPgHttpException() map 23505/23503/23514 → 409/400
  utils/auth.utils.ts          generateJwtToken
  logger/ (AppLogger, winston)   redis/ (RedisService, @Global)
modules/
  auth/                 Google OAuth + entities role, user_sys, user_identity
  users/                users + roles (ตัวเดียวที่บังคับ JWT)
  <table>/              CRUD 1 module ต่อ 1 ตาราง (ดูรายชื่อด้านล่าง)
  aggregate/            endpoint ที่อ่าน/เขียนหลายตารางพร้อมกันใน transaction
  data/raw_data/        อ่านไฟล์ xlsx จาก MinIO bucket "raw-data" จัดกลุ่มตาม paper
  data/clean_data/      pipeline ทำความสะอาด Excel → gold JSON
  minio/                upload / replace / delete / list / presigned url / download
```

### Per-table modules (CRUD มาตรฐาน)
lookup: `unit`, `property`, `process-type`, `material`, `perovskite-composition`, `vendor`, `material-source`, `solvent-system`, `solvent-component`
data: `paper`, `sample`, `layer`, `process-step`, `process-param`, `layer-ingredient`, `measurement`, `stability-test`

แต่ละตัวมี `X.module.ts`, `X.controller.ts`, `X.service.ts`, `dto/X.dto.ts`, `entities/X.entity.ts` และ route = ชื่อ folder (kebab-case)
บางตัวมี route พิเศษ เช่น `GET /paper/summary`, `GET /perovskite-composition/material/:id`, `POST /perovskite-composition/resolve`

### Aggregate modules
- `device` — 1 device = 1 sample + paper + layers(ingredients, steps→params) + measurements + stability. `GET /device`, `GET /device/:sample_id`, `POST /device`
- `paper-detail` — paper + creator + ทุก sample. `GET/PUT /paper-detail/:id`, `POST /paper-detail` ← **client ใช้ตัวนี้ save ฟอร์มกรอกข้อมูลทั้ง paper**
  - ingredient รับ `vendor_id`, `purity_pct`, `grade` → `resolveSource()` หา / สร้าง `material_source` แล้วเก็บเป็น `layer_ingredient.source_id`
  - วัสดุต้องมีใน dictionary อยู่แล้ว (ยกเว้น perovskite ที่สร้างจาก composition) · label ของ solvent system ใช้ชื่อย่อในวงเล็บ
- `material-detail` — material + composition (`PUT :id/composition`)
- `solvent-system-detail` — solvent system + components (`PUT :id/components`)

## Pattern ที่ต้องทำตาม (ต้นแบบ: `modules/unit/`, `modules/sample/`)

**Controller**: `@ApiTags`, `@ApiBearerAuth('access-token')`, `@ApiOperation`/`@ApiResponse` ทุก endpoint, เรียก service แล้ว return ตรงๆ
- route `GET /` = search (ไม่มี filter = ดึงทั้งหมด), `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id`
- id ที่เป็น BIGINT ใช้ `@Param('id', ParseBigIntPipe) id: string`; integer id ของ lookup ใช้ `ParseIntPipe` / string PK ใช้ตรงๆ

**DTO**: 3 class ต่อไฟล์ — `SearchXDto` (filter + `keyword`, `sort_by`, `sort_order`, `limit`, `offset`), `CreateXDto`, `UpdateXDto` (ทุก field optional)
- ใช้ class-validator + `@ApiProperty`/`@ApiPropertyOptional` พร้อม `example`; query number ต้อง `@Type(() => Number)`
- FK ที่เป็น BIGINT ใช้ `@IsBigIntId()`

**Service**:
- `search()` เขียน **raw SQL** ผ่าน `this.dataSource.query(query, values)` — parameter `$1..$n` เท่านั้น, `COUNT(*) OVER() as total_count`, `sort_by` ต้องผ่าน whitelist `SORTABLE_COLUMNS` (ห้าม interpolate input ผู้ใช้)
- `findById/create/update/delete` ใช้ TypeORM repository
- `create` ที่ PK มาจาก client ใช้ `insert()` ไม่ใช่ `save()` (save จะเขียนทับเงียบๆ)
- `update` สร้าง object `updates` เฉพาะ field ที่ไม่ใช่ `undefined`; ว่าง → `BadRequestException('No fields to update!')`
- เช็คมีอยู่จริงก่อน update/delete → `NotFoundException`
- catch: `const httpError = toPgHttpException(error, 'Label', 'create'|'update'|'delete'); if (httpError) throw httpError;` แล้ว `logger.error(...)` + `InternalServerErrorException`
- log ด้วย `this.logger.debug/error(message, 'ClassName', meta)` (AppLogger) ไม่ใช้ console

**Response shape** (ทุก endpoint): `{ success: true, data, message? }` — list คืน array ที่แต่ละแถวมี `total_count`

**Entity**: ระบุ `name` + `type` ทุก column ให้ตรงกับ SQL ใน `nio-perov-db/scripts/create_data_tables.py`; BIGINT → ประกาศเป็น `string` ใน TS

**Module ใหม่**: `TypeOrmModule.forFeature([Entity])`, export service, แล้ว import เข้า `app.module.ts` (autoLoadEntities เปิดอยู่) + เพิ่มตารางใน python script ฝั่ง db

## Auth / สิทธิ์
- JWT payload (`common/interface/payload.interface.ts`): `{ type: 'user', user_id, email, first_name, last_name, role_id, role, access }` (มี type institution ค้างมาจาก template เก่า)
- `AuthMiddleware` ผูกไว้เฉพาะ `UsersController`, `RolesController` → **endpoint อื่นทั้งหมดยังเปิด public** (ไม่ต้องมี token)
- `AccessGuard` เป็น global แต่ทำงานเฉพาะ handler ที่มี `@Access('resource', 'read'|'create'|'update'|'delete')`; ถ้าไม่มี `req.user` → 403
- จะบังคับ login ทั้งระบบ: เปลี่ยน `forRoutes(...)` เป็น `'*'` ใน `app.module.ts` (คง exclude ไว้)
- Google OAuth: state เก็บใน cookie `nio_perov_oauth_state` (CSRF), ผู้ใช้ใหม่ได้ role `user`, บัญชี `flag_valid=false` → redirect `?error=inactive`

## Clean-data pipeline (`modules/data/clean_data/`)
6 step แยก class กัน, `CleanDataService` แค่ต่อกัน:
`01-ingest` (อ่าน xlsx) → `02-structure` → `03-standardize` → `04-resolve` (map alias → canonical ด้วย dictionary) → `05-validate` (QC gate) → `06-load` (shape เป็นแถวตาม DB + `v_device_summary`)
- API: `GET /clean-data/steps`, `POST /clean-data/run` (upload xlsx, `?until=<step>`), `POST /clean-data/steps/:step` (ส่ง state JSON ของ step ก่อนหน้า)
- step ที่รับต้องได้ state ของ step ก่อนหน้าเท่านั้น (`state.step === previous`)
- **ยังไม่เขียนลง DB** — load คืน JSON (upsert key = `(doi, sample_no)` จะเสียบที่ `06-load.step.ts`)
- `dictionaries/*.csv` คือ source of truth ของ alias + lookup (seed DB ด้วย `nio-perov-db/scripts/seed_lookup_tables.py`) — แก้ CSV แล้วอาจต้อง seed ใหม่
- `lib/` = helper บริสุทธิ์ (fuzzy, numeric, perovskite formula, solvent, doi, qc)
- CLI output ไปที่ `clean-output/{clean,quarantine,steps}/` + `summary.json`

## อื่นๆ
- `trigger.config.ts` (Trigger.dev) ชี้ `./src/trigger` ซึ่งยังไม่มี — `dev:main` ยังไม่ได้ใช้จริง; deps bullmq/amqplib/azure blob/nodemailer มีใน package.json แต่ยังไม่ได้ใช้
- `present.html`, `nginx/` เป็นของเก่า (nginx ชี้ port 7200 ซึ่งไม่ใช่ค่าจริง)
- import path ใช้ทั้ง relative และ `src/...` (มี moduleNameMapper ใน jest รองรับ)
