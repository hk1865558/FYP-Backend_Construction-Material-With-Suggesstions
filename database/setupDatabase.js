const fs = require('fs');
const path = require('path');
const argon2 = require('argon2');

const backendDir = path.resolve(__dirname, '..');
process.chdir(backendDir);
const { sql, poolPromise } = require(path.join(backendDir, 'config', 'db'));

async function runSetup() {
    const pool = await poolPromise;

    // 1. Run DDL & base material seed batches (split on GO)
    const sqlText = fs.readFileSync(
        path.join(__dirname, 'BuildMateDB_Schema_And_Seed.sql'),
        'utf8'
    );
    const batches = sqlText
        .split(/^\s*GO\s*$/gim)
        .map((b) => b.trim())
        .filter(Boolean);

    for (const batch of batches) {
        await pool.request().batch(batch);
    }
    console.log('Schema enhancements, category unification (Bricks/Cement/Sand/Crush), vehicles & labor tables applied.');

    const roleRes = await pool.request().query(`SELECT RoleID FROM dbo.Roles WHERE RoleName = 'Vendor'`);
    const vendorRoleId = roleRes.recordset[0]?.RoleID;
    if (!vendorRoleId) throw new Error('Vendor role missing in dbo.Roles');

    // Update existing VendorID=1 (Rawalpindi Saddar) -> Category 2 (Bricks, Cement, Sand & Crush)
    await pool.request().query(`
        UPDATE dbo.VendorProfiles
        SET Latitude = ISNULL(Latitude, 33.597300),
            Longitude = ISNULL(Longitude, 73.047900),
            City = ISNULL(City, 'Rawalpindi'),
            PrimaryCategoryID = ISNULL(PrimaryCategoryID, 2),
            DeliveryBaseCharge = 1200
        WHERE VendorID = 1;
    `);

    // Update existing CustomerProfiles coordinates (Rawalpindi default if null)
    await pool.request().query(`
        UPDATE dbo.CustomerProfiles
        SET City = ISNULL(City, 'Rawalpindi'),
            Address = ISNULL(Address, 'Commercial Market, Rawalpindi'),
            Latitude = ISNULL(Latitude, 33.636800),
            Longitude = ISNULL(Longitude, 73.069500);
    `);

    // Category-specific vendors across Rawalpindi, Islamabad & Lahore
    // Notice: Category 2 = Bricks, Cement, Sand & Crush (all 4 in one category)
    // Categories 1, 6, 7, 8, 9, 10, 11 each have separate specialized vendors
    const categoryVendors = [
        {
            fullName: 'Al-Falah Masonry & Aggregates',
            email: 'vendor.alfalah@buildmate.com',
            phone: '03015551122',
            shopName: 'Al-Falah Construction Depot',
            shopAddress: 'Chaklala Scheme III, Rawalpindi',
            city: 'Rawalpindi',
            description: 'Wholesale Bricks, Cement, Sand & Crush supplier in Rawalpindi',
            lat: 33.5774,
            lng: 73.0956,
            primaryCategoryId: 2,
            deliveryBaseCharge: 950,
            priceMultiplier: 0.94,
            dehariRate: 2800,
            helperRate: 1400,
            thekaRate: 440,
            workScope: 'GrayStructure',
        },
        {
            fullName: 'Capital Steel Works',
            email: 'vendor.capital@buildmate.com',
            phone: '03025553344',
            shopName: 'Capital Builders Mart',
            shopAddress: 'Sector I-10/3 Industrial Area, Islamabad',
            city: 'Islamabad',
            description: 'Authorized Grade-60/40 Deformed Steel Rebar distributor',
            lat: 33.6492,
            lng: 73.0352,
            primaryCategoryId: 1,
            deliveryBaseCharge: 1200,
            priceMultiplier: 0.98,
            dehariRate: 2600,
            helperRate: 1300,
            thekaRate: 75,
            workScope: 'GrayStructure',
        },
        {
            fullName: 'Lahore Mega Masonry Depot',
            email: 'vendor.lahore@buildmate.com',
            phone: '03035556677',
            shopName: 'Lahore Mega Supplies',
            shopAddress: 'Thokar Niaz Baig, Lahore',
            city: 'Lahore',
            description: 'Bulk Bricks, Cement, Sand & Crush dealer in Lahore',
            lat: 31.4914,
            lng: 74.2421,
            primaryCategoryId: 2,
            deliveryBaseCharge: 3500,
            priceMultiplier: 0.90,
            dehariRate: 2500,
            helperRate: 1200,
            thekaRate: 410,
            workScope: 'GrayStructure',
        },
        {
            fullName: 'Pindi Iron & Steel Store',
            email: 'vendor.steel.rwp@buildmate.com',
            phone: '03045551001',
            shopName: 'Pindi Iron & Steel Store',
            shopAddress: 'Pirwadhai Mor, Rawalpindi',
            city: 'Rawalpindi',
            description: 'Lowest-rate local deformed rebar & binding wire supplier',
            lat: 33.6285,
            lng: 73.0185,
            primaryCategoryId: 1,
            deliveryBaseCharge: 900,
            priceMultiplier: 0.95,
            dehariRate: 2500,
            helperRate: 1250,
            thekaRate: 68,
            workScope: 'GrayStructure',
        },
        {
            fullName: 'Pearl Tiles & Marble Gallery',
            email: 'vendor.tiles@buildmate.com',
            phone: '03045551002',
            shopName: 'Pearl Tiles & Marble Gallery',
            shopAddress: 'Murree Road, Rawalpindi',
            city: 'Rawalpindi',
            description: 'Floor tiles, anti-skid bath tiles, wall tiles & local marble',
            lat: 33.6331,
            lng: 73.0715,
            primaryCategoryId: 6,
            deliveryBaseCharge: 850,
            priceMultiplier: 0.96,
            dehariRate: 3000,
            helperRate: 1400,
            thekaRate: 95,
            workScope: 'Finishing',
        },
        {
            fullName: 'Islamabad Tile Emporium',
            email: 'vendor.tiles.isb@buildmate.com',
            phone: '03045551003',
            shopName: 'Islamabad Tile Emporium',
            shopAddress: 'G-11 Markaz, Islamabad',
            city: 'Islamabad',
            description: 'Porcelain tiles & marble showroom with certified tile masons',
            lat: 33.6680,
            lng: 73.0010,
            primaryCategoryId: 6,
            deliveryBaseCharge: 1350,
            priceMultiplier: 1.03,
            dehariRate: 3200,
            helperRate: 1500,
            thekaRate: 110,
            workScope: 'Finishing',
        },
        {
            fullName: 'Chinar Woodcraft & Doors',
            email: 'vendor.wood@buildmate.com',
            phone: '03045551004',
            shopName: 'Chinar Woodcraft & Doors',
            shopAddress: 'Sadiqabad Timber Market, Rawalpindi',
            city: 'Rawalpindi',
            description: 'Solid & semi-solid timber doors with carpenter installation',
            lat: 33.6350,
            lng: 73.0810,
            primaryCategoryId: 7,
            deliveryBaseCharge: 800,
            priceMultiplier: 0.97,
            dehariRate: 2800,
            helperRate: 1350,
            thekaRate: 55,
            workScope: 'Finishing',
        },
        {
            fullName: 'ColorPlus Paints & Ceiling',
            email: 'vendor.paint@buildmate.com',
            phone: '03045551005',
            shopName: 'ColorPlus Paints & Ceiling',
            shopAddress: '6th Road, Satellite Town, Rawalpindi',
            city: 'Rawalpindi',
            description: 'Emulsion, distemper, weather-shield paint & false ceiling',
            lat: 33.6425,
            lng: 73.0732,
            primaryCategoryId: 8,
            deliveryBaseCharge: 650,
            priceMultiplier: 0.95,
            dehariRate: 2400,
            helperRate: 1200,
            thekaRate: 65,
            workScope: 'Finishing',
        },
        {
            fullName: 'BrightLine Electrical House',
            email: 'vendor.electrical@buildmate.com',
            phone: '03045551006',
            shopName: 'BrightLine Electrical House',
            shopAddress: 'College Road, Rawalpindi',
            city: 'Rawalpindi',
            description: 'LED lights, ceiling fans, modular switches & house wiring',
            lat: 33.6090,
            lng: 73.0580,
            primaryCategoryId: 9,
            deliveryBaseCharge: 550,
            priceMultiplier: 0.96,
            dehariRate: 2500,
            helperRate: 1200,
            thekaRate: 50,
            workScope: 'Finishing',
        },
        {
            fullName: 'Royal Sanitary & Bathware',
            email: 'vendor.sanitary@buildmate.com',
            phone: '03045551007',
            shopName: 'Royal Sanitary & Bathware',
            shopAddress: 'Banni Chowk, Rawalpindi',
            city: 'Rawalpindi',
            description: 'Ceramic commodes, wash basins, mixers & kitchen sinks',
            lat: 33.6152,
            lng: 73.0531,
            primaryCategoryId: 10,
            deliveryBaseCharge: 750,
            priceMultiplier: 0.96,
            dehariRate: 2700,
            helperRate: 1300,
            thekaRate: 60,
            workScope: 'Finishing',
        },
        {
            fullName: 'GlazeTech Aluminium & Glass',
            email: 'vendor.aluminium@buildmate.com',
            phone: '03045551008',
            shopName: 'GlazeTech Aluminium & Glass',
            shopAddress: 'Bahria Town Phase 7 Link Road, Rawalpindi',
            city: 'Rawalpindi',
            description: 'Anodized aluminium doors, sliding windows & tempered glass',
            lat: 33.5410,
            lng: 73.1120,
            primaryCategoryId: 11,
            deliveryBaseCharge: 900,
            priceMultiplier: 0.97,
            dehariRate: 2700,
            helperRate: 1300,
            thekaRate: 52,
            workScope: 'Finishing',
        },
    ];

    const passwordHash = await argon2.hash('Vendor@123');

    for (const v of categoryVendors) {
        const existingUser = await pool.request()
            .input('Email', sql.NVarChar(150), v.email)
            .query(`SELECT UserID FROM dbo.Users WHERE Email = @Email`);

        let userId = existingUser.recordset[0]?.UserID;
        if (!userId) {
            const uRes = await pool.request()
                .input('RoleID', sql.Int, vendorRoleId)
                .input('FullName', sql.NVarChar(100), v.fullName)
                .input('Email', sql.NVarChar(150), v.email)
                .input('PasswordHash', sql.NVarChar(255), passwordHash)
                .input('Phone', sql.NVarChar(20), v.phone)
                .query(`
                    INSERT INTO dbo.Users (RoleID, FullName, Email, PasswordHash, Phone)
                    OUTPUT INSERTED.UserID
                    VALUES (@RoleID, @FullName, @Email, @PasswordHash, @Phone);
                `);
            userId = uRes.recordset[0].UserID;

            await pool.request()
                .input('UserID', sql.Int, userId)
                .input('ShopName', sql.NVarChar(150), v.shopName)
                .input('ShopAddress', sql.NVarChar(300), v.shopAddress)
                .input('City', sql.NVarChar(100), v.city)
                .input('Description', sql.NVarChar(500), v.description)
                .input('Latitude', sql.Decimal(9, 6), v.lat)
                .input('Longitude', sql.Decimal(9, 6), v.lng)
                .input('PrimaryCategoryID', sql.Int, v.primaryCategoryId)
                .input('DeliveryBaseCharge', sql.Decimal(12, 2), v.deliveryBaseCharge)
                .query(`
                    INSERT INTO dbo.VendorProfiles (UserID, ShopName, ShopAddress, City, Description, Latitude, Longitude, PrimaryCategoryID, DeliveryBaseCharge)
                    VALUES (@UserID, @ShopName, @ShopAddress, @City, @Description, @Latitude, @Longitude, @PrimaryCategoryID, @DeliveryBaseCharge);
                `);
        } else {
            await pool.request()
                .input('UserID', sql.Int, userId)
                .input('PrimaryCategoryID', sql.Int, v.primaryCategoryId)
                .query(`
                    UPDATE dbo.VendorProfiles
                    SET PrimaryCategoryID = @PrimaryCategoryID
                    WHERE UserID = @UserID;
                `);
        }
    }

    // 2. Enforce strict category isolation on existing seed vendors:
    // Remove unreferenced out-of-category VendorMaterials, or mark referenced ones unavailable
    await pool.request().query(`
        DELETE VM
        FROM dbo.VendorMaterials VM
        INNER JOIN dbo.VendorProfiles VP ON VP.VendorID = VM.VendorID
        INNER JOIN dbo.Materials M ON M.MaterialID = VM.MaterialID
        WHERE VP.PrimaryCategoryID IS NOT NULL
          AND M.CategoryID <> VP.PrimaryCategoryID
          AND NOT EXISTS (SELECT 1 FROM dbo.BOQItems BI WHERE BI.SelectedVendorMaterialID = VM.VendorMaterialID)
          AND NOT EXISTS (SELECT 1 FROM dbo.OrderItems OI WHERE OI.VendorMaterialID = VM.VendorMaterialID);

        UPDATE VM
        SET VM.IsAvailable = 0
        FROM dbo.VendorMaterials VM
        INNER JOIN dbo.VendorProfiles VP ON VP.VendorID = VM.VendorID
        INNER JOIN dbo.Materials M ON M.MaterialID = VM.MaterialID
        WHERE VP.PrimaryCategoryID IS NOT NULL
          AND M.CategoryID <> VP.PrimaryCategoryID;
    `);

    const baseRatesByMaterial = {
        'Bricks': 16,
        'Cement': 1280,
        'Sand': 185,
        'Crush': 210,
        'Steel': 275,
        "Tile 2' x 2'": 280,
        "Tile 1' x 1' anti-skid": 230,
        'Marble (local)': 220,
        'Wall tile 8" x 12"': 210,
        'Wall tile 12" x 18"': 260,
        'Emulsion': 48,
        'Distemper': 30,
        'Weather-shield paint': 65,
        'Plaster & fall ceiling': 155,
        'Wood Door': 24000,
        'Aluminium Door': 18500,
        'Aluminium Window': 14500,
        'Western Commode': 19500,
        'Wash Basin': 8500,
        'Shower & Mixer Set': 11500,
        'Kitchen Sink': 12500,
        'Panel Light': 850,
        'Ceiling Fan': 7800,
        'Switches & Sockets': 450,
    };

    const qualityMultiplier = {
        'Class A': 1.15,
        'Class B': 1.0,
        'Class C': 0.85,
    };

    const vendorMultiplierByShop = new Map(categoryVendors.map((v) => [v.shopName, v.priceMultiplier]));
    const vendorLaborByShop = new Map(categoryVendors.map((v) => [v.shopName, v]));

    const vendorsRes = await pool.request().query(`
        SELECT VendorID, ShopName, PrimaryCategoryID, FullName, Phone, City
        FROM dbo.VendorProfiles VP
        INNER JOIN dbo.Users U ON U.UserID = VP.UserID
        WHERE VP.PrimaryCategoryID IS NOT NULL;
    `);

    const matQualRes = await pool.request().query(`
        SELECT M.MaterialID, M.CategoryID, M.MaterialName, MQ.QualityID, MQ.QualityName
        FROM dbo.Materials M
        INNER JOIN dbo.MaterialQualities MQ ON MQ.MaterialID = M.MaterialID
        WHERE M.IsActive = 1 AND MQ.IsActive = 1;
    `);

    for (const vendor of vendorsRes.recordset) {
        const vMult = vendorMultiplierByShop.get(vendor.ShopName) || 1.0;
        const ownMatQuals = matQualRes.recordset.filter(
            (mq) => Number(mq.CategoryID) === Number(vendor.PrimaryCategoryID)
        );

        // Seed only materials belonging to this vendor's registered category
        for (const mq of ownMatQuals) {
            const exists = await pool.request()
                .input('VendorID', sql.Int, vendor.VendorID)
                .input('MaterialID', sql.Int, mq.MaterialID)
                .input('QualityID', sql.Int, mq.QualityID)
                .query(`
                    SELECT VendorMaterialID
                    FROM dbo.VendorMaterials
                    WHERE VendorID = @VendorID AND MaterialID = @MaterialID AND QualityID = @QualityID
                `);

            if (exists.recordset.length === 0) {
                const base = baseRatesByMaterial[mq.MaterialName] || 100;
                const qMult = qualityMultiplier[mq.QualityName] || 1.0;
                const price = Math.round(base * qMult * vMult * 100) / 100;
                const qty = mq.MaterialName === 'Bricks' ? 250000 : 50000;

                await pool.request()
                    .input('VendorID', sql.Int, vendor.VendorID)
                    .input('MaterialID', sql.Int, mq.MaterialID)
                    .input('QualityID', sql.Int, mq.QualityID)
                    .input('PricePerUnit', sql.Decimal(14, 2), price)
                    .input('AvailableQuantity', sql.Decimal(14, 3), qty)
                    .query(`
                        INSERT INTO dbo.VendorMaterials (VendorID, MaterialID, QualityID, PricePerUnit, AvailableQuantity, IsAvailable)
                        VALUES (@VendorID, @MaterialID, @QualityID, @PricePerUnit, @AvailableQuantity, 1);
                    `);
            }
        }

        // Seed default vehicles if vendor has none
        const vehCountRes = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`SELECT COUNT(*) AS cnt FROM dbo.VendorVehicles WHERE VendorID = @VendorID;`);

        if (Number(vehCountRes.recordset[0].cnt) === 0) {
            const code = String(vendor.VendorID).padStart(2, '0');
            const defaultVehicles = [
                {
                    name: Number(vendor.PrimaryCategoryID) <= 2 ? 'Hino Bedford Dumper' : 'Mazda Shehzore Delivery Van',
                    type: Number(vendor.PrimaryCategoryID) <= 2 ? 'Dumper Truck' : 'Mazda Pickup',
                    num: `RIK-${10 + Number(vendor.VendorID)}${code}`,
                    driver: `${vendor.FullName.split(' ')[0]} Driver 1`,
                    phone: vendor.Phone || '03001234567',
                    cap: Number(vendor.PrimaryCategoryID) <= 2 ? '5000 Bricks / 200 Bags' : '3.5 Ton',
                },
                {
                    name: 'Suzuki Ravi Site Pickup',
                    type: 'Suzuki Pickup',
                    num: `IDG-${40 + Number(vendor.VendorID)}${code}`,
                    driver: `${vendor.FullName.split(' ')[0]} Driver 2`,
                    phone: vendor.Phone || '03009876543',
                    cap: '1 Ton Rapid Dispatch',
                },
            ];

            for (const veh of defaultVehicles) {
                await pool.request()
                    .input('VendorID', sql.Int, vendor.VendorID)
                    .input('VehicleName', sql.NVarChar(100), veh.name)
                    .input('VehicleType', sql.NVarChar(60), veh.type)
                    .input('VehicleNumber', sql.NVarChar(40), veh.num)
                    .input('DriverName', sql.NVarChar(100), veh.driver)
                    .input('DriverPhone', sql.NVarChar(20), veh.phone)
                    .input('Capacity', sql.NVarChar(80), veh.cap)
                    .query(`
                        INSERT INTO dbo.VendorVehicles (VendorID, VehicleName, VehicleType, VehicleNumber, DriverName, DriverPhone, Capacity, IsAvailable, IsActive)
                        VALUES (@VendorID, @VehicleName, @VehicleType, @VehicleNumber, @DriverName, @DriverPhone, @Capacity, 1, 1);
                    `);
            }
        }

        // Seed default Dehari & Theka labor rate if vendor has none
        const labCountRes = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`SELECT COUNT(*) AS cnt FROM dbo.VendorLaborRates WHERE VendorID = @VendorID;`);

        if (Number(labCountRes.recordset[0].cnt) === 0) {
            const cfg = vendorLaborByShop.get(vendor.ShopName);
            const scope = cfg?.workScope || ([1, 2].includes(Number(vendor.PrimaryCategoryID)) ? 'GrayStructure' : 'Finishing');
            const dehariRate = cfg?.dehariRate || (scope === 'GrayStructure' ? 2800 : 2700);
            const helperRate = cfg?.helperRate || 1400;
            const thekaRate = cfg?.thekaRate || (scope === 'GrayStructure' ? 450 : 80);

            await pool.request()
                .input('VendorID', sql.Int, vendor.VendorID)
                .input('CategoryID', sql.Int, vendor.PrimaryCategoryID)
                .input('WorkScope', sql.NVarChar(20), scope)
                .input('DehariRatePerDay', sql.Decimal(12, 2), dehariRate)
                .input('DehariHelperRatePerDay', sql.Decimal(12, 2), helperRate)
                .input('ThekaRatePerSqFt', sql.Decimal(12, 2), thekaRate)
                .input('Notes', sql.NVarChar(300), `${scope === 'GrayStructure' ? 'Mason / Steel' : 'Finishing Technician'} Dehari & Contract rates`)
                .query(`
                    INSERT INTO dbo.VendorLaborRates (VendorID, CategoryID, WorkScope, DehariRatePerDay, DehariHelperRatePerDay, ThekaRatePerSqFt, ThekaUnitLabel, Notes, IsAvailable)
                    VALUES (@VendorID, @CategoryID, @WorkScope, @DehariRatePerDay, @DehariHelperRatePerDay, @ThekaRatePerSqFt, 'sq ft', @Notes, 1);
                `);
        }
    }

    const summary = await pool.request().query(`
        SELECT
            (SELECT COUNT(*) FROM dbo.MaterialCategories WHERE IsActive = 1) AS ActiveCategoriesCount,
            (SELECT COUNT(*) FROM dbo.Materials WHERE IsActive = 1) AS MaterialsCount,
            (SELECT COUNT(*) FROM dbo.MaterialQualities) AS QualitiesCount,
            (SELECT COUNT(*) FROM dbo.VendorProfiles) AS VendorsCount,
            (SELECT COUNT(*) FROM dbo.VendorMaterials WHERE IsAvailable = 1) AS ActiveVendorMaterialsCount,
            (SELECT COUNT(*) FROM dbo.VendorVehicles WHERE IsActive = 1) AS VehiclesCount,
            (SELECT COUNT(*) FROM dbo.VendorLaborRates WHERE IsAvailable = 1) AS LaborRatesCount;
    `);
    console.log('Seed summary:', summary.recordset[0]);
    process.exit(0);
}

runSetup().catch((err) => {
    console.error('Setup failed:', err);
    process.exit(1);
});
