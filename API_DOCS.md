# BuildMate REST API & Cross-Platform Integration Guide

This backend serves **React JS**, **Next.js**, **React Native**, and **iOS (Swift)** clients uniformly over JSON REST APIs with JWT Bearer authentication and permissive CORS.

- **Base URL**: `http://localhost:5000/api` (use your LAN IP e.g. `http://192.168.x.x:5000/api` for physical iOS / Android devices)
- **Auth Header**: `Authorization: Bearer <jwt_token>`
- **Database**: Microsoft SQL Server (`BuildMateDB`)
- **Setup & Seed Script**: [BuildMateDB_Schema_And_Seed.sql](./database/BuildMateDB_Schema_And_Seed.sql) & `node database/setupDatabase.js`

---

## 1. Authentication (`/api/auth`)
- `POST /api/auth/register/customer` — `{ fullName, email, password, phone?, city?, address? }`
- `POST /api/auth/register/vendor` — `{ fullName, email, password, shopName, primaryCategoryId (required), phone?, city?, shopAddress?, deliveryBaseCharge? }`
  - `primaryCategoryId` locks the vendor to their registered category (`CategoryID = 2` is **`Bricks, Cement, Sand & Crush`** combined; `Steel`, `Tiles`, `Wood`, `Paint`, `Electrical`, `Sanitary`, `Aluminium` are separate categories).
- `POST /api/auth/register/architect` — `{ fullName, email, password, phone?, qualification?, officeAddress? }`
- `POST /api/auth/login` — `{ email, password }` OR `{ identifier, password }` (supports email or phone) → returns `{ success, token, user }` (includes `primaryCategoryId`, `primaryCategoryName` for Vendors)
- `GET /api/auth/me` — returns full user & profile summary (`userId`, `fullName`, `email`, `phone`, `role`, `customerId`/`vendorId`/`architectId`, `city`, `address`, `shopName`, `primaryCategoryId`, `primaryCategoryName`)
- `PUT /api/auth/change-password` — `{ currentPassword, newPassword, confirmPassword }`
- `POST /api/auth/forgot-password` / `POST /api/auth/reset-password`

---

## 2. Public Catalog (`/api/catalog`)
- `GET /api/catalog/categories` — Lists all active `MaterialCategories` (`8` categories, with Bricks/Cement/Sand/Crush unified under Category `2`).

---

## 3. Customer Module (`/api/customer`) — Requires `Customer` JWT
- `GET /api/customer/dashboard` — Customer profile + recent projects with estimated cost & suggested vendor
- `GET /api/customer/profile` & `PUT /api/customer/profile` — Update `fullName`, `phone`, `city`, `address`, `latitude`, `longitude`
- `GET /api/customer/plot-options` — Predefined `PlotSizes` and `PlotDimensions`
- `GET /api/customer/designs?dimensionId=<id>` — Published architect designs matching exact plot dimension
- `GET /api/customer/designs/:designId` — Full design details (floors, rooms, structural BOQ, finishing BOQ, roof slabs, files metadata)
- `GET /api/customer/designs/files/:fileId?inline=true` — Binary image stream (requires Bearer token)
- `GET /api/customer/materials` — All active `Materials` + `MaterialQualities` (`Class A`, `Class B`, `Class C`)
- `POST /api/customer/projects` — `{ designId, projectName?, mode: 'select' | 'customize' }` → clones Architect design into `CustomerProject` + `DesignVersion` + initial live vendor-priced BOQ
- `GET /api/customer/projects` & `GET /api/customer/projects/:projectId` — Customer project list & full project state
- `PUT /api/customer/projects/:projectId/floors/:floorNumber/save-plan` — Strict Ground/First Floor plan customization (Doors/Windows add/remove/resize, Shared Wall `9"`/`4.5"` thickness, `Open wall` toggle) & syncs floor BOQ (`billScope`)
- `PUT /api/customer/projects/:projectId/floors/:floorNumber/finishing` — Save floor room finishing `{ rooms: [...], updateBoq?: true }`
- `PUT /api/customer/projects/:projectId/material-selections` — `{ selections: [{ materialId, qualityId }], billScope: 'gray' | 'full' }`
- `PUT /api/customer/projects/:projectId/labor-selections` — Floor-wise Gray Structure & Finishing **Dehari vs Theka** labor `{ selections: [{ workScope: 'GrayStructure'|'Finishing', floorNumber: 0|1, laborMode: 'None'|'Dehari'|'Theka', workersCount, helperCount, daysCount }], billScope }`
- `GET /api/customer/projects/:projectId/bill?billScope=gray|full&vendorByCategory=...` — Category-wise Nearest & Lowest-Price Vendor Bill + live Dehari/Theka rates & floor-wise labor totals
- `POST /api/customer/projects/:projectId/bill/refresh` — `{ vendorId?, vendorByCategory?, billScope? }` → refreshes live `VendorMaterials` & `VendorLaborRates` and returns `refreshSummary.priceChanges`
- `POST /api/customer/projects/:projectId/orders` — `{ categoryId?, categoryIds?, vendorId?, vendorByCategory?, fulfillmentType: 'VendorDelivery' | 'SelfPickup', deliveryAddress?, billScope? }` → pass `categoryId` (e.g. `1` for Steel only) to order a single category selectively, or omit to order all categories; validates live `VendorMaterials.AvailableQuantity` before deducting stock (`{ order, orders }`)
- `GET /api/customer/deliveries` & `GET /api/customer/deliveries/:orderId` — Live order & delivery tracking with assigned vehicle (`VehicleName`, `VehicleType`, `VehicleNumber`, `DeliveryPersonName`, `DeliveryPersonPhone`), `ExpectedDeliveryDate`, `DeliveryTimeSlot`, and vendor-updated status timeline

---

## 4. Vendor Module (`/api/vendor`) — Requires `Vendor` JWT
- `GET /api/vendor/dashboard` — KPIs (`totalMaterials`, `totalOrders`, `totalVehicles`, `totalRevenue`), category info, recent orders, recent rates
- `GET /api/vendor/profile` & `PUT /api/vendor/profile` — Shop profile, city, address, `deliveryBaseCharge` (`PrimaryCategoryID` locked post-signup)
- `GET /api/vendor/catalog` — Category-locked catalog (only materials matching vendor's `PrimaryCategoryID` across `Class A`, `Class B`, `Class C`)
- `GET /api/vendor/materials` — Vendor's priced listings in their registered category
- `POST /api/vendor/materials` — Upsert `{ materialId, qualityId, pricePerUnit, availableQuantity, isAvailable }` (`403` if material belongs to another category)
- `PUT /api/vendor/materials/bulk` — Bulk update `{ items: [...] }` within registered category
- `PUT /api/vendor/materials/:vendorMaterialId` — Update price/stock
- `GET /api/vendor/vehicles`, `POST /api/vendor/vehicles`, `PUT /api/vendor/vehicles/:vehicleId`, `DELETE /api/vendor/vehicles/:vehicleId` — Manage delivery fleet (`vehicleName`, `vehicleType`, `vehicleNumber`, `driverName`, `driverPhone`, `capacity`, `isAvailable`)
- `GET /api/vendor/labor-rates` & `PUT /api/vendor/labor-rates` — Manage `{ dehariRatePerDay, dehariHelperRatePerDay, thekaRatePerSqFt, notes, isAvailable }` for vendor's category (`GrayStructure` / `Finishing`)
- `GET /api/vendor/orders` & `GET /api/vendor/orders/:orderId` — Customer category orders & items
- `PATCH /api/vendor/orders/:orderId/status` — `{ status: 'Accepted' | 'Rejected' | 'Processing' | 'Ready for Delivery' | 'Ready for Collection' | 'Completed' | 'Cancelled', rejectionReason? }`
- `PUT /api/vendor/orders/:orderId/delivery` — Assign fleet `{ vehicleId?, vehicleName?, vehicleType?, vehicleNumber?, deliveryPersonName?, deliveryPersonPhone?, deliveryCharges?, expectedDeliveryDate, deliveryTimeSlot, deliveryStatus, remarks? }`

---

## 5. Architect Module (`/api/architect`) — Requires `Architect` JWT
- Existing Architect endpoints (`profile`, `designs`, `floors`, `rooms`, `walls`, `openings`, `pillars`, `beams`, `staircases`, `roof-slabs`, `boq`, `finishing`) remain intact.
