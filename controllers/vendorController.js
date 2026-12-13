const { sql, poolPromise } = require('../config/db');

const getVendorProfileRow = async (userId) => {
    const pool = await poolPromise;
    const res = await pool.request()
        .input('UserID', sql.Int, userId)
        .query(`
            SELECT
                VP.VendorID,
                VP.UserID,
                VP.ShopName,
                VP.ShopAddress,
                VP.City,
                VP.Description,
                VP.Latitude,
                VP.Longitude,
                VP.PrimaryCategoryID,
                MC.CategoryName AS PrimaryCategoryName,
                VP.DeliveryBaseCharge,
                U.FullName,
                U.Email,
                U.Phone
            FROM dbo.VendorProfiles VP
            INNER JOIN dbo.Users U ON U.UserID = VP.UserID
            LEFT JOIN dbo.MaterialCategories MC ON MC.CategoryID = VP.PrimaryCategoryID
            WHERE VP.UserID = @UserID AND U.IsActive = 1;
        `);
    return res.recordset[0] || null;
};

// ==========================================
// GET /api/vendor/dashboard
// ==========================================
const getVendorDashboard = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const pool = await poolPromise;
        const statsRes = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`
                SELECT
                    (SELECT COUNT(*) FROM dbo.VendorMaterials WHERE VendorID = @VendorID) AS totalMaterials,
                    (SELECT COUNT(*) FROM dbo.VendorMaterials WHERE VendorID = @VendorID AND IsAvailable = 1) AS availableMaterials,
                    (SELECT COUNT(*) FROM dbo.Orders WHERE VendorID = @VendorID) AS totalOrders,
                    (SELECT COUNT(*) FROM dbo.Orders WHERE VendorID = @VendorID AND OrderStatus = 'Pending') AS pendingOrders,
                    (SELECT COUNT(*) FROM dbo.Orders WHERE VendorID = @VendorID AND OrderStatus IN ('Accepted', 'Processing', 'Ready for Delivery', 'Ready for Collection')) AS activeOrders,
                    (SELECT COUNT(*) FROM dbo.Orders WHERE VendorID = @VendorID AND OrderStatus = 'Completed') AS completedOrders,
                    (SELECT ISNULL(SUM(GrandTotal), 0) FROM dbo.Orders WHERE VendorID = @VendorID AND OrderStatus NOT IN ('Rejected', 'Cancelled')) AS totalRevenue,
                    (SELECT COUNT(*) FROM dbo.VendorVehicles WHERE VendorID = @VendorID AND IsActive = 1) AS totalVehicles;

                SELECT TOP 6
                    O.OrderID AS orderId,
                    O.OrderNumber AS orderNumber,
                    O.OrderDate AS orderDate,
                    O.FulfillmentType AS fulfillmentType,
                    O.Subtotal AS subtotal,
                    O.DeliveryCharges AS deliveryCharges,
                    O.GrandTotal AS grandTotal,
                    O.OrderStatus AS orderStatus,
                    CU.FullName AS customerName,
                    CU.Phone AS customerPhone,
                    CP.City AS customerCity,
                    D.DeliveryStatus AS deliveryStatus
                FROM dbo.Orders O
                INNER JOIN dbo.CustomerProfiles CP ON CP.CustomerID = O.CustomerID
                INNER JOIN dbo.Users CU ON CU.UserID = CP.UserID
                LEFT JOIN dbo.Deliveries D ON D.OrderID = O.OrderID
                WHERE O.VendorID = @VendorID
                ORDER BY O.OrderDate DESC, O.OrderID DESC;

                SELECT TOP 8
                    VM.VendorMaterialID AS vendorMaterialId,
                    M.MaterialName AS materialName,
                    M.Unit AS unit,
                    MC.CategoryName AS categoryName,
                    MQ.QualityName AS qualityName,
                    VM.PricePerUnit AS pricePerUnit,
                    VM.AvailableQuantity AS availableQuantity,
                    VM.IsAvailable AS isAvailable,
                    VM.LastUpdated AS lastUpdated
                FROM dbo.VendorMaterials VM
                INNER JOIN dbo.Materials M ON M.MaterialID = VM.MaterialID
                INNER JOIN dbo.MaterialCategories MC ON MC.CategoryID = M.CategoryID
                INNER JOIN dbo.MaterialQualities MQ ON MQ.QualityID = VM.QualityID
                WHERE VM.VendorID = @VendorID
                ORDER BY VM.LastUpdated DESC, VM.VendorMaterialID DESC;
            `);

        const statsRow = statsRes.recordsets[0][0] || {};
        const recentOrders = statsRes.recordsets[1] || [];
        const recentMaterials = statsRes.recordsets[2] || [];

        return res.status(200).json({
            success: true,
            vendor: {
                vendorId: vendor.VendorID,
                userId: vendor.UserID,
                fullName: vendor.FullName,
                email: vendor.Email,
                phone: vendor.Phone,
                shopName: vendor.ShopName,
                shopAddress: vendor.ShopAddress,
                city: vendor.City,
                description: vendor.Description,
                primaryCategoryId: vendor.PrimaryCategoryID,
                primaryCategoryName: vendor.PrimaryCategoryName || null,
                deliveryBaseCharge: Number(vendor.DeliveryBaseCharge || 0),
            },
            stats: {
                totalMaterials: Number(statsRow.totalMaterials || 0),
                availableMaterials: Number(statsRow.availableMaterials || 0),
                totalOrders: Number(statsRow.totalOrders || 0),
                pendingOrders: Number(statsRow.pendingOrders || 0),
                activeOrders: Number(statsRow.activeOrders || 0),
                completedOrders: Number(statsRow.completedOrders || 0),
                totalRevenue: Number(statsRow.totalRevenue || 0),
                totalVehicles: Number(statsRow.totalVehicles || 0),
            },
            recentOrders,
            recentMaterials,
        });
    } catch (error) {
        console.error('Vendor dashboard error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to load vendor dashboard.',
        });
    }
};

// ==========================================
// GET /api/vendor/profile
// ==========================================
const getVendorProfile = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        return res.status(200).json({
            success: true,
            profile: {
                vendorId: vendor.VendorID,
                userId: vendor.UserID,
                fullName: vendor.FullName,
                email: vendor.Email,
                phone: vendor.Phone,
                shopName: vendor.ShopName,
                shopAddress: vendor.ShopAddress,
                city: vendor.City,
                description: vendor.Description,
                latitude: vendor.Latitude != null ? Number(vendor.Latitude) : null,
                longitude: vendor.Longitude != null ? Number(vendor.Longitude) : null,
                primaryCategoryId: vendor.PrimaryCategoryID,
                primaryCategoryName: vendor.PrimaryCategoryName || null,
                deliveryBaseCharge: Number(vendor.DeliveryBaseCharge || 0),
            },
        });
    } catch (error) {
        console.error('Get vendor profile error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to load vendor profile.',
        });
    }
};

// ==========================================
// PUT /api/vendor/profile
// ==========================================
const updateVendorProfile = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const {
            fullName,
            phone,
            shopName,
            shopAddress,
            city,
            description,
            latitude,
            longitude,
            deliveryBaseCharge,
            primaryCategoryId,
        } = req.body || {};

        if (!shopName || !String(shopName).trim()) {
            return res.status(400).json({
                success: false,
                message: 'Shop name is required.',
            });
        }

        const pool = await poolPromise;

        if (fullName || phone !== undefined) {
            await pool.request()
                .input('UserID', sql.Int, req.user.userId)
                .input('FullName', sql.NVarChar(100), String(fullName || vendor.FullName).trim())
                .input('Phone', sql.NVarChar(20), phone !== undefined ? String(phone || '').trim() || null : vendor.Phone)
                .query(`
                    UPDATE dbo.Users
                    SET FullName = @FullName,
                        Phone = @Phone
                    WHERE UserID = @UserID;
                `);
        }

        await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .input('ShopName', sql.NVarChar(150), String(shopName).trim())
            .input('ShopAddress', sql.NVarChar(300), shopAddress !== undefined ? String(shopAddress || '').trim() || null : vendor.ShopAddress)
            .input('City', sql.NVarChar(100), city !== undefined ? String(city || '').trim() || null : vendor.City)
            .input('Description', sql.NVarChar(500), description !== undefined ? String(description || '').trim() || null : vendor.Description)
            .input('Latitude', sql.Decimal(9, 6), latitude !== undefined && latitude !== '' && latitude !== null ? Number(latitude) : vendor.Latitude)
            .input('Longitude', sql.Decimal(9, 6), longitude !== undefined && longitude !== '' && longitude !== null ? Number(longitude) : vendor.Longitude)
            .input('PrimaryCategoryID', sql.Int, vendor.PrimaryCategoryID || (primaryCategoryId ? Number(primaryCategoryId) : null))
            .input('DeliveryBaseCharge', sql.Decimal(12, 2), deliveryBaseCharge !== undefined && deliveryBaseCharge !== '' ? Math.max(0, Number(deliveryBaseCharge)) : Number(vendor.DeliveryBaseCharge || 500))
            .query(`
                UPDATE dbo.VendorProfiles
                SET ShopName = @ShopName,
                    ShopAddress = @ShopAddress,
                    City = @City,
                    Description = @Description,
                    Latitude = @Latitude,
                    Longitude = @Longitude,
                    PrimaryCategoryID = @PrimaryCategoryID,
                    DeliveryBaseCharge = @DeliveryBaseCharge
                WHERE VendorID = @VendorID;
            `);

        return res.status(200).json({
            success: true,
            message: 'Vendor profile updated successfully.',
        });
    } catch (error) {
        console.error('Update vendor profile error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to update vendor profile.',
        });
    }
};

// ==========================================
// GET /api/vendor/catalog
// Full catalog of Materials x Qualities with this vendor's current pricing
// ==========================================
const getVendorCatalog = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const pool = await poolPromise;
        const result = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .input('PrimaryCategoryID', sql.Int, vendor.PrimaryCategoryID || null)
            .query(`
                SELECT CategoryID AS categoryId, CategoryName AS categoryName, Description AS description
                FROM dbo.MaterialCategories
                WHERE IsActive = 1
                  AND (@PrimaryCategoryID IS NULL OR CategoryID = @PrimaryCategoryID)
                ORDER BY CategoryID;

                SELECT
                    M.MaterialID AS materialId,
                    M.CategoryID AS categoryId,
                    MC.CategoryName AS categoryName,
                    M.MaterialName AS materialName,
                    M.Specification AS specification,
                    M.Unit AS unit,
                    M.Description AS description,
                    MQ.QualityID AS qualityId,
                    MQ.QualityName AS qualityName,
                    MQ.QualityDescription AS qualityDescription,
                    VM.VendorMaterialID AS vendorMaterialId,
                    VM.PricePerUnit AS pricePerUnit,
                    VM.AvailableQuantity AS availableQuantity,
                    ISNULL(VM.IsAvailable, 0) AS isAvailable,
                    VM.LastUpdated AS lastUpdated
                FROM dbo.Materials M
                INNER JOIN dbo.MaterialCategories MC ON MC.CategoryID = M.CategoryID
                INNER JOIN dbo.MaterialQualities MQ ON MQ.MaterialID = M.MaterialID
                LEFT JOIN dbo.VendorMaterials VM
                    ON VM.MaterialID = M.MaterialID
                    AND VM.QualityID = MQ.QualityID
                    AND VM.VendorID = @VendorID
                WHERE M.IsActive = 1 AND MQ.IsActive = 1
                  AND (@PrimaryCategoryID IS NULL OR M.CategoryID = @PrimaryCategoryID)
                ORDER BY MC.CategoryID, M.MaterialID, MQ.QualityName;
            `);

        return res.status(200).json({
            success: true,
            primaryCategoryId: vendor.PrimaryCategoryID || null,
            primaryCategoryName: vendor.PrimaryCategoryName || null,
            categories: result.recordsets[0] || [],
            catalog: result.recordsets[1] || [],
        });
    } catch (error) {
        console.error('Get vendor catalog error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve material catalog.',
        });
    }
};

// ==========================================
// GET /api/vendor/materials
// ==========================================
const getVendorMaterials = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const pool = await poolPromise;
        const result = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .input('PrimaryCategoryID', sql.Int, vendor.PrimaryCategoryID || null)
            .query(`
                SELECT
                    VM.VendorMaterialID AS vendorMaterialId,
                    VM.VendorID AS vendorId,
                    VM.MaterialID AS materialId,
                    VM.QualityID AS qualityId,
                    M.CategoryID AS categoryId,
                    MC.CategoryName AS categoryName,
                    M.MaterialName AS materialName,
                    M.Specification AS specification,
                    M.Unit AS unit,
                    MQ.QualityName AS qualityName,
                    VM.PricePerUnit AS pricePerUnit,
                    VM.AvailableQuantity AS availableQuantity,
                    VM.IsAvailable AS isAvailable,
                    VM.LastUpdated AS lastUpdated
                FROM dbo.VendorMaterials VM
                INNER JOIN dbo.Materials M ON M.MaterialID = VM.MaterialID
                INNER JOIN dbo.MaterialCategories MC ON MC.CategoryID = M.CategoryID
                INNER JOIN dbo.MaterialQualities MQ ON MQ.QualityID = VM.QualityID
                WHERE VM.VendorID = @VendorID
                  AND (@PrimaryCategoryID IS NULL OR M.CategoryID = @PrimaryCategoryID)
                ORDER BY MC.CategoryName, M.MaterialName, MQ.QualityName;
            `);

        return res.status(200).json({
            success: true,
            materials: result.recordset || [],
        });
    } catch (error) {
        console.error('Get vendor materials error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to load vendor materials.',
        });
    }
};

// ==========================================
// POST /api/vendor/materials
// Upserts a vendor material listing (price & stock)
// ==========================================
const upsertVendorMaterial = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const {
            materialId,
            qualityId,
            pricePerUnit,
            availableQuantity = 0,
            isAvailable = true,
        } = req.body || {};

        const mId = Number(materialId);
        const qId = Number(qualityId);
        const price = Number(pricePerUnit);
        const qty = Number(availableQuantity);

        if (!Number.isInteger(mId) || mId <= 0 || !Number.isInteger(qId) || qId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Valid materialId and qualityId are required.',
            });
        }

        if (!Number.isFinite(price) || price < 0) {
            return res.status(400).json({
                success: false,
                message: 'Price per unit must be a non-negative number.',
            });
        }

        if (!Number.isFinite(qty) || qty < 0) {
            return res.status(400).json({
                success: false,
                message: 'Available quantity must be a non-negative number.',
            });
        }

        const pool = await poolPromise;

        // Verify Material + Quality pair exists & belongs to this vendor's registered category
        const mqCheck = await pool.request()
            .input('MaterialID', sql.Int, mId)
            .input('QualityID', sql.Int, qId)
            .query(`
                SELECT MQ.QualityID, M.CategoryID
                FROM dbo.MaterialQualities MQ
                INNER JOIN dbo.Materials M ON M.MaterialID = MQ.MaterialID
                WHERE MQ.MaterialID = @MaterialID AND MQ.QualityID = @QualityID AND MQ.IsActive = 1 AND M.IsActive = 1;
            `);

        if (mqCheck.recordset.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid material and quality combination.',
            });
        }

        if (
            vendor.PrimaryCategoryID &&
            Number(mqCheck.recordset[0].CategoryID) !== Number(vendor.PrimaryCategoryID)
        ) {
            return res.status(403).json({
                success: false,
                message: `Category restricted: you can only manage materials in "${vendor.PrimaryCategoryName || 'your registered category'}".`,
            });
        }

        const existing = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .input('MaterialID', sql.Int, mId)
            .input('QualityID', sql.Int, qId)
            .query(`
                SELECT VendorMaterialID
                FROM dbo.VendorMaterials
                WHERE VendorID = @VendorID AND MaterialID = @MaterialID AND QualityID = @QualityID;
            `);

        let vendorMaterialId;
        if (existing.recordset.length > 0) {
            vendorMaterialId = existing.recordset[0].VendorMaterialID;
            await pool.request()
                .input('VendorMaterialID', sql.Int, vendorMaterialId)
                .input('PricePerUnit', sql.Decimal(14, 2), price)
                .input('AvailableQuantity', sql.Decimal(14, 3), qty)
                .input('IsAvailable', sql.Bit, Boolean(isAvailable))
                .query(`
                    UPDATE dbo.VendorMaterials
                    SET PricePerUnit = @PricePerUnit,
                        AvailableQuantity = @AvailableQuantity,
                        IsAvailable = @IsAvailable,
                        LastUpdated = SYSDATETIME()
                    WHERE VendorMaterialID = @VendorMaterialID;
                `);
        } else {
            const ins = await pool.request()
                .input('VendorID', sql.Int, vendor.VendorID)
                .input('MaterialID', sql.Int, mId)
                .input('QualityID', sql.Int, qId)
                .input('PricePerUnit', sql.Decimal(14, 2), price)
                .input('AvailableQuantity', sql.Decimal(14, 3), qty)
                .input('IsAvailable', sql.Bit, Boolean(isAvailable))
                .query(`
                    INSERT INTO dbo.VendorMaterials (VendorID, MaterialID, QualityID, PricePerUnit, AvailableQuantity, IsAvailable, LastUpdated)
                    OUTPUT INSERTED.VendorMaterialID
                    VALUES (@VendorID, @MaterialID, @QualityID, @PricePerUnit, @AvailableQuantity, @IsAvailable, SYSDATETIME());
                `);
            vendorMaterialId = ins.recordset[0].VendorMaterialID;
        }

        return res.status(200).json({
            success: true,
            message: 'Material price saved successfully.',
            vendorMaterialId,
        });
    } catch (error) {
        console.error('Upsert vendor material error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to save vendor material price.',
        });
    }
};

// ==========================================
// PUT /api/vendor/materials/:vendorMaterialId
// ==========================================
const updateVendorMaterial = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const vendorMaterialId = Number(req.params.vendorMaterialId);
        if (!Number.isInteger(vendorMaterialId) || vendorMaterialId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid vendorMaterialId.',
            });
        }

        const { pricePerUnit, availableQuantity, isAvailable } = req.body || {};
        const pool = await poolPromise;

        const existing = await pool.request()
            .input('VendorMaterialID', sql.Int, vendorMaterialId)
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`
                SELECT VendorMaterialID, PricePerUnit, AvailableQuantity, IsAvailable
                FROM dbo.VendorMaterials
                WHERE VendorMaterialID = @VendorMaterialID AND VendorID = @VendorID;
            `);

        if (existing.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Material listing not found for this vendor.',
            });
        }

        const current = existing.recordset[0];
        const nextPrice =
            pricePerUnit !== undefined ? Number(pricePerUnit) : Number(current.PricePerUnit);
        const nextQty =
            availableQuantity !== undefined
                ? Number(availableQuantity)
                : Number(current.AvailableQuantity);
        const nextAvail =
            isAvailable !== undefined ? Boolean(isAvailable) : Boolean(current.IsAvailable);

        if (!Number.isFinite(nextPrice) || nextPrice < 0 || !Number.isFinite(nextQty) || nextQty < 0) {
            return res.status(400).json({
                success: false,
                message: 'Price and quantity must be valid non-negative numbers.',
            });
        }

        await pool.request()
            .input('VendorMaterialID', sql.Int, vendorMaterialId)
            .input('PricePerUnit', sql.Decimal(14, 2), nextPrice)
            .input('AvailableQuantity', sql.Decimal(14, 3), nextQty)
            .input('IsAvailable', sql.Bit, nextAvail)
            .query(`
                UPDATE dbo.VendorMaterials
                SET PricePerUnit = @PricePerUnit,
                    AvailableQuantity = @AvailableQuantity,
                    IsAvailable = @IsAvailable,
                    LastUpdated = SYSDATETIME()
                WHERE VendorMaterialID = @VendorMaterialID;
            `);

        return res.status(200).json({
            success: true,
            message: 'Material price updated successfully.',
        });
    } catch (error) {
        console.error('Update vendor material error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to update material price.',
        });
    }
};

// ==========================================
// PUT /api/vendor/materials/bulk
// ==========================================
const bulkUpdateVendorMaterials = async (req, res) => {
    let transaction;
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const items = req.body?.items;
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'At least one material item is required.',
            });
        }

        const pool = await poolPromise;
        let allowedMaterialIds = null;
        if (vendor.PrimaryCategoryID) {
            const allowedRes = await pool.request()
                .input('CategoryID', sql.Int, vendor.PrimaryCategoryID)
                .query(`SELECT MaterialID FROM dbo.Materials WHERE CategoryID = @CategoryID AND IsActive = 1;`);
            allowedMaterialIds = new Set(allowedRes.recordset.map((r) => Number(r.MaterialID)));
        }

        transaction = new sql.Transaction(pool);
        await transaction.begin();

        let skippedOutOfCategory = 0;
        for (const item of items) {
            const mId = Number(item.materialId);
            const qId = Number(item.qualityId);
            const price = Number(item.pricePerUnit);
            const qty = Number(item.availableQuantity ?? 0);
            const avail = item.isAvailable !== undefined ? Boolean(item.isAvailable) : true;

            if (!Number.isInteger(mId) || !Number.isInteger(qId) || !Number.isFinite(price) || price < 0) {
                continue;
            }
            if (allowedMaterialIds && !allowedMaterialIds.has(mId)) {
                skippedOutOfCategory += 1;
                continue;
            }

            const existing = await new sql.Request(transaction)
                .input('VendorID', sql.Int, vendor.VendorID)
                .input('MaterialID', sql.Int, mId)
                .input('QualityID', sql.Int, qId)
                .query(`
                    SELECT VendorMaterialID
                    FROM dbo.VendorMaterials
                    WHERE VendorID = @VendorID AND MaterialID = @MaterialID AND QualityID = @QualityID;
                `);

            if (existing.recordset.length > 0) {
                await new sql.Request(transaction)
                    .input('VendorMaterialID', sql.Int, existing.recordset[0].VendorMaterialID)
                    .input('PricePerUnit', sql.Decimal(14, 2), price)
                    .input('AvailableQuantity', sql.Decimal(14, 3), Math.max(0, qty))
                    .input('IsAvailable', sql.Bit, avail)
                    .query(`
                        UPDATE dbo.VendorMaterials
                        SET PricePerUnit = @PricePerUnit,
                            AvailableQuantity = @AvailableQuantity,
                            IsAvailable = @IsAvailable,
                            LastUpdated = SYSDATETIME()
                        WHERE VendorMaterialID = @VendorMaterialID;
                    `);
            } else {
                await new sql.Request(transaction)
                    .input('VendorID', sql.Int, vendor.VendorID)
                    .input('MaterialID', sql.Int, mId)
                    .input('QualityID', sql.Int, qId)
                    .input('PricePerUnit', sql.Decimal(14, 2), price)
                    .input('AvailableQuantity', sql.Decimal(14, 3), Math.max(0, qty))
                    .input('IsAvailable', sql.Bit, avail)
                    .query(`
                        INSERT INTO dbo.VendorMaterials (VendorID, MaterialID, QualityID, PricePerUnit, AvailableQuantity, IsAvailable, LastUpdated)
                        VALUES (@VendorID, @MaterialID, @QualityID, @PricePerUnit, @AvailableQuantity, @IsAvailable, SYSDATETIME());
                    `);
            }
        }

        if (allowedMaterialIds && skippedOutOfCategory === items.length) {
            await transaction.rollback();
            transaction = null;
            return res.status(403).json({
                success: false,
                message: `Category restricted: all submitted items belong outside your category (${vendor.PrimaryCategoryName || ''}).`,
            });
        }

        await transaction.commit();
        transaction = null;

        return res.status(200).json({
            success: true,
            message: 'Bulk material prices updated successfully.',
        });
    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch {}
        }
        console.error('Bulk update vendor materials error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to update material prices.',
        });
    }
};

// ==========================================
// GET /api/vendor/orders
// ==========================================
const getVendorOrders = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const pool = await poolPromise;
        const result = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`
                SELECT
                    O.OrderID AS orderId,
                    O.BOQVersionID AS boqVersionId,
                    O.OrderNumber AS orderNumber,
                    O.OrderDate AS orderDate,
                    O.FulfillmentType AS fulfillmentType,
                    O.Subtotal AS subtotal,
                    O.DeliveryCharges AS deliveryCharges,
                    O.GrandTotal AS grandTotal,
                    O.OrderStatus AS orderStatus,
                    O.RejectionReason AS rejectionReason,
                    O.AcceptedAt AS acceptedAt,
                    CU.FullName AS customerName,
                    CU.Phone AS customerPhone,
                    CU.Email AS customerEmail,
                    CP.City AS customerCity,
                    CP.Address AS customerAddress,
                    D.DeliveryID AS deliveryId,
                    D.VehicleID AS vehicleId,
                    D.VehicleName AS vehicleName,
                    D.VehicleType AS vehicleType,
                    D.DeliveryStatus AS deliveryStatus,
                    D.DeliveryPersonName AS deliveryPersonName,
                    D.DeliveryPersonPhone AS deliveryPersonPhone,
                    D.VehicleNumber AS vehicleNumber,
                    D.ExpectedDeliveryDate AS expectedDeliveryDate,
                    D.DeliveryTimeSlot AS deliveryTimeSlot,
                    (SELECT COUNT(*) FROM dbo.OrderItems OI WHERE OI.OrderID = O.OrderID) AS itemsCount
                FROM dbo.Orders O
                INNER JOIN dbo.CustomerProfiles CP ON CP.CustomerID = O.CustomerID
                INNER JOIN dbo.Users CU ON CU.UserID = CP.UserID
                LEFT JOIN dbo.Deliveries D ON D.OrderID = O.OrderID
                WHERE O.VendorID = @VendorID
                ORDER BY O.OrderDate DESC, O.OrderID DESC;
            `);

        return res.status(200).json({
            success: true,
            orders: result.recordset || [],
        });
    } catch (error) {
        console.error('Get vendor orders error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to load vendor orders.',
        });
    }
};

// ==========================================
// GET /api/vendor/orders/:orderId
// ==========================================
const getVendorOrderDetails = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const orderId = Number(req.params.orderId);
        if (!Number.isInteger(orderId) || orderId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid orderId.',
            });
        }

        const pool = await poolPromise;
        const result = await pool.request()
            .input('OrderID', sql.Int, orderId)
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`
                SELECT
                    O.OrderID AS orderId,
                    O.OrderNumber AS orderNumber,
                    O.OrderDate AS orderDate,
                    O.FulfillmentType AS fulfillmentType,
                    O.Subtotal AS subtotal,
                    O.DeliveryCharges AS deliveryCharges,
                    O.GrandTotal AS grandTotal,
                    O.OrderStatus AS orderStatus,
                    O.RejectionReason AS rejectionReason,
                    O.AcceptedAt AS acceptedAt,
                    CU.FullName AS customerName,
                    CU.Phone AS customerPhone,
                    CU.Email AS customerEmail,
                    CP.City AS customerCity,
                    CP.Address AS customerAddress
                FROM dbo.Orders O
                INNER JOIN dbo.CustomerProfiles CP ON CP.CustomerID = O.CustomerID
                INNER JOIN dbo.Users CU ON CU.UserID = CP.UserID
                WHERE O.OrderID = @OrderID AND O.VendorID = @VendorID;

                SELECT
                    OI.OrderItemID AS orderItemId,
                    OI.MaterialID AS materialId,
                    M.MaterialName AS materialName,
                    MQ.QualityName AS qualityName,
                    OI.Quantity AS quantity,
                    OI.Unit AS unit,
                    OI.UnitPrice AS unitPrice,
                    OI.TotalAmount AS totalAmount
                FROM dbo.OrderItems OI
                INNER JOIN dbo.Materials M ON M.MaterialID = OI.MaterialID
                INNER JOIN dbo.MaterialQualities MQ ON MQ.QualityID = OI.QualityID
                WHERE OI.OrderID = @OrderID;

                SELECT * FROM dbo.Deliveries WHERE OrderID = @OrderID;

                SELECT
                    OrderStatusHistoryID AS id,
                    PreviousStatus AS previousStatus,
                    NewStatus AS newStatus,
                    ChangedAt AS changedAt,
                    Remarks AS remarks
                FROM dbo.OrderStatusHistory
                WHERE OrderID = @OrderID
                ORDER BY ChangedAt ASC, OrderStatusHistoryID ASC;
            `);

        const order = result.recordsets[0][0];
        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found for this vendor.',
            });
        }

        const delivery = result.recordsets[2][0] || null;
        let deliveryHistory = [];
        if (delivery) {
            const dh = await pool.request()
                .input('DeliveryID', sql.Int, delivery.DeliveryID)
                .query(`
                    SELECT
                        DeliveryStatusHistoryID AS id,
                        PreviousStatus AS previousStatus,
                        NewStatus AS newStatus,
                        ChangedAt AS changedAt,
                        Remarks AS remarks
                    FROM dbo.DeliveryStatusHistory
                    WHERE DeliveryID = @DeliveryID
                    ORDER BY ChangedAt ASC, DeliveryStatusHistoryID ASC;
                `);
            deliveryHistory = dh.recordset || [];
        }

        return res.status(200).json({
            success: true,
            order,
            items: result.recordsets[1] || [],
            delivery: delivery
                ? {
                      deliveryId: delivery.DeliveryID,
                      vehicleId: delivery.VehicleID || null,
                      vehicleName: delivery.VehicleName || null,
                      deliveryPersonName: delivery.DeliveryPersonName,
                      deliveryPersonPhone: delivery.DeliveryPersonPhone,
                      vehicleNumber: delivery.VehicleNumber,
                      vehicleType: delivery.VehicleType,
                      deliveryCharges: Number(delivery.DeliveryCharges || 0),
                      expectedDeliveryDate: delivery.ExpectedDeliveryDate,
                      deliveryTimeSlot: delivery.DeliveryTimeSlot || null,
                      actualDeliveryDate: delivery.ActualDeliveryDate,
                      deliveryStatus: delivery.DeliveryStatus,
                  }
                : null,
            orderHistory: result.recordsets[3] || [],
            deliveryHistory,
        });
    } catch (error) {
        console.error('Get vendor order details error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to load order details.',
        });
    }
};

// ==========================================
// PATCH /api/vendor/orders/:orderId/status
// ==========================================
const updateVendorOrderStatus = async (req, res) => {
    let transaction;
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const orderId = Number(req.params.orderId);
        const { status, rejectionReason, deliveryCharges, remarks } = req.body || {};

        const allowedStatuses = [
            'Accepted',
            'Rejected',
            'Processing',
            'Ready for Delivery',
            'Ready for Collection',
            'Completed',
            'Cancelled',
        ];

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `Status must be one of: ${allowedStatuses.join(', ')}`,
            });
        }

        const pool = await poolPromise;
        transaction = new sql.Transaction(pool);
        await transaction.begin();

        const ordRes = await new sql.Request(transaction)
            .input('OrderID', sql.Int, orderId)
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`
                SELECT OrderID, OrderStatus, Subtotal, DeliveryCharges, FulfillmentType
                FROM dbo.Orders
                WHERE OrderID = @OrderID AND VendorID = @VendorID;
            `);

        if (ordRes.recordset.length === 0) {
            await transaction.rollback();
            transaction = null;
            return res.status(404).json({
                success: false,
                message: 'Order not found for this vendor.',
            });
        }

        const current = ordRes.recordset[0];
        const nextDeliveryCharge =
            deliveryCharges !== undefined && deliveryCharges !== null
                ? Math.max(0, Number(deliveryCharges))
                : Number(current.DeliveryCharges || 0);
        const nextGrandTotal =
            Math.round((Number(current.Subtotal) + nextDeliveryCharge) * 100) / 100;

        // Restore reserved stock back to VendorMaterials when an active order is Rejected or Cancelled
        if (
            !['Rejected', 'Cancelled'].includes(current.OrderStatus) &&
            ['Rejected', 'Cancelled'].includes(status)
        ) {
            await new sql.Request(transaction)
                .input('OrderID', sql.Int, orderId)
                .query(`
                    UPDATE VM
                    SET VM.AvailableQuantity = VM.AvailableQuantity + Agg.TotalQty,
                        VM.LastUpdated = SYSDATETIME()
                    FROM dbo.VendorMaterials VM
                    INNER JOIN (
                        SELECT VendorMaterialID, SUM(Quantity) AS TotalQty
                        FROM dbo.OrderItems
                        WHERE OrderID = @OrderID
                          AND VendorMaterialID IS NOT NULL
                        GROUP BY VendorMaterialID
                    ) Agg ON Agg.VendorMaterialID = VM.VendorMaterialID;
                `);
        }

        await new sql.Request(transaction)
            .input('OrderID', sql.Int, orderId)
            .input('OrderStatus', sql.NVarChar(30), status)
            .input('RejectionReason', sql.NVarChar(300), status === 'Rejected' ? rejectionReason || 'Rejected by vendor' : null)
            .input('DeliveryCharges', sql.Decimal(14, 2), nextDeliveryCharge)
            .input('GrandTotal', sql.Decimal(14, 2), nextGrandTotal)
            .input('SetAccepted', sql.Bit, status === 'Accepted' ? 1 : 0)
            .query(`
                UPDATE dbo.Orders
                SET OrderStatus = @OrderStatus,
                    RejectionReason = @RejectionReason,
                    DeliveryCharges = @DeliveryCharges,
                    GrandTotal = @GrandTotal,
                    AcceptedAt = CASE WHEN @SetAccepted = 1 AND AcceptedAt IS NULL THEN SYSDATETIME() ELSE AcceptedAt END
                WHERE OrderID = @OrderID;
            `);

        await new sql.Request(transaction)
            .input('OrderID', sql.Int, orderId)
            .input('PreviousStatus', sql.NVarChar(30), current.OrderStatus)
            .input('NewStatus', sql.NVarChar(30), status)
            .input('Remarks', sql.NVarChar(300), remarks || rejectionReason || `Updated to ${status}`)
            .query(`
                INSERT INTO dbo.OrderStatusHistory (OrderID, PreviousStatus, NewStatus, Remarks)
                VALUES (@OrderID, @PreviousStatus, @NewStatus, @Remarks);
            `);

        // Ensure Deliveries record exists for VendorDelivery or Accepted orders
        const delCheck = await new sql.Request(transaction)
            .input('OrderID', sql.Int, orderId)
            .query(`SELECT DeliveryID, DeliveryStatus FROM dbo.Deliveries WHERE OrderID = @OrderID;`);

        if (delCheck.recordset.length === 0 && status !== 'Rejected' && status !== 'Cancelled') {
            const dStatus =
                status === 'Processing'
                    ? 'Preparing'
                    : status === 'Ready for Delivery'
                      ? 'Dispatched'
                      : status === 'Completed'
                        ? 'Delivered'
                        : 'Pending';

            const insDel = await new sql.Request(transaction)
                .input('OrderID', sql.Int, orderId)
                .input('DeliveryCharges', sql.Decimal(12, 2), nextDeliveryCharge)
                .input('DeliveryStatus', sql.NVarChar(30), dStatus)
                .query(`
                    INSERT INTO dbo.Deliveries (OrderID, DeliveryCharges, DeliveryStatus)
                    OUTPUT INSERTED.DeliveryID
                    VALUES (@OrderID, @DeliveryCharges, @DeliveryStatus);
                `);

            await new sql.Request(transaction)
                .input('DeliveryID', sql.Int, insDel.recordset[0].DeliveryID)
                .input('PreviousStatus', sql.NVarChar(30), null)
                .input('NewStatus', sql.NVarChar(30), dStatus)
                .input('Remarks', sql.NVarChar(300), `Delivery initialized on order ${status}`)
                .query(`
                    INSERT INTO dbo.DeliveryStatusHistory (DeliveryID, PreviousStatus, NewStatus, Remarks)
                    VALUES (@DeliveryID, @PreviousStatus, @NewStatus, @Remarks);
                `);
        }

        await transaction.commit();
        transaction = null;

        return res.status(200).json({
            success: true,
            message: `Order status updated to ${status}.`,
        });
    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch {}
        }
        console.error('Update vendor order status error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to update order status.',
        });
    }
};

// ==========================================
// PUT /api/vendor/orders/:orderId/delivery
// ==========================================
const updateVendorDelivery = async (req, res) => {
    let transaction;
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor profile not found.',
            });
        }

        const orderId = Number(req.params.orderId);
        const {
            vehicleId,
            vehicleName,
            deliveryPersonName,
            deliveryPersonPhone,
            vehicleNumber,
            vehicleType,
            deliveryCharges,
            expectedDeliveryDate,
            deliveryTimeSlot,
            deliveryStatus,
            remarks,
        } = req.body || {};

        const allowedDeliveryStatuses = [
            'Pending',
            'Preparing',
            'Dispatched',
            'In Transit',
            'Delivered',
            'Failed',
        ];

        if (deliveryStatus && !allowedDeliveryStatuses.includes(deliveryStatus)) {
            return res.status(400).json({
                success: false,
                message: `Delivery status must be one of: ${allowedDeliveryStatuses.join(', ')}`,
            });
        }

        const pool = await poolPromise;
        transaction = new sql.Transaction(pool);
        await transaction.begin();

        const ordRes = await new sql.Request(transaction)
            .input('OrderID', sql.Int, orderId)
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`
                SELECT OrderID, OrderStatus, Subtotal, DeliveryCharges
                FROM dbo.Orders
                WHERE OrderID = @OrderID AND VendorID = @VendorID;
            `);

        if (ordRes.recordset.length === 0) {
            await transaction.rollback();
            transaction = null;
            return res.status(404).json({
                success: false,
                message: 'Order not found for this vendor.',
            });
        }

        const order = ordRes.recordset[0];
        const nextCharge =
            deliveryCharges !== undefined && deliveryCharges !== null && deliveryCharges !== ''
                ? Math.max(0, Number(deliveryCharges))
                : Number(order.DeliveryCharges || 0);

        const delRes = await new sql.Request(transaction)
            .input('OrderID', sql.Int, orderId)
            .query(`SELECT * FROM dbo.Deliveries WHERE OrderID = @OrderID;`);

        let chosenVehicle = null;
        if (vehicleId) {
            const vRes = await new sql.Request(transaction)
                .input('VehicleID', sql.Int, Number(vehicleId))
                .input('VendorID', sql.Int, vendor.VendorID)
                .query(`
                    SELECT VehicleID, VehicleName, VehicleType, VehicleNumber, DriverName, DriverPhone
                    FROM dbo.VendorVehicles
                    WHERE VehicleID = @VehicleID AND VendorID = @VendorID AND IsActive = 1;
                `);
            if (vRes.recordset.length === 0) {
                await transaction.rollback();
                transaction = null;
                return res.status(400).json({
                    success: false,
                    message: 'Selected vehicle was not found for this vendor.',
                });
            }
            chosenVehicle = vRes.recordset[0];
        }

        const effVehicleId = chosenVehicle ? chosenVehicle.VehicleID : (vehicleId === null ? null : delRes.recordset[0]?.VehicleID || null);
        const effVehicleName = chosenVehicle ? chosenVehicle.VehicleName : (vehicleName !== undefined ? vehicleName || null : delRes.recordset[0]?.VehicleName || null);
        const effDriverName = chosenVehicle ? chosenVehicle.DriverName : (deliveryPersonName !== undefined ? deliveryPersonName || null : delRes.recordset[0]?.DeliveryPersonName || null);
        const effDriverPhone = chosenVehicle ? chosenVehicle.DriverPhone : (deliveryPersonPhone !== undefined ? deliveryPersonPhone || null : delRes.recordset[0]?.DeliveryPersonPhone || null);
        const effVehicleNumber = chosenVehicle ? chosenVehicle.VehicleNumber : (vehicleNumber !== undefined ? vehicleNumber || null : delRes.recordset[0]?.VehicleNumber || null);
        const effVehicleType = chosenVehicle ? chosenVehicle.VehicleType : (vehicleType !== undefined ? vehicleType || null : delRes.recordset[0]?.VehicleType || null);
        const effTimeSlot = deliveryTimeSlot !== undefined ? deliveryTimeSlot || null : delRes.recordset[0]?.DeliveryTimeSlot || null;

        let deliveryId;
        let prevDelStatus = null;
        const nextDelStatus = deliveryStatus || delRes.recordset[0]?.DeliveryStatus || 'Pending';

        if (delRes.recordset.length === 0) {
            const ins = await new sql.Request(transaction)
                .input('OrderID', sql.Int, orderId)
                .input('VehicleID', sql.Int, effVehicleId)
                .input('VehicleName', sql.NVarChar(100), effVehicleName)
                .input('DeliveryPersonName', sql.NVarChar(100), effDriverName)
                .input('DeliveryPersonPhone', sql.NVarChar(20), effDriverPhone)
                .input('VehicleNumber', sql.NVarChar(30), effVehicleNumber)
                .input('VehicleType', sql.NVarChar(50), effVehicleType)
                .input('DeliveryCharges', sql.Decimal(12, 2), nextCharge)
                .input('ExpectedDeliveryDate', sql.DateTime2, expectedDeliveryDate ? new Date(expectedDeliveryDate) : null)
                .input('DeliveryTimeSlot', sql.NVarChar(80), effTimeSlot)
                .input('DeliveryStatus', sql.NVarChar(30), nextDelStatus)
                .query(`
                    INSERT INTO dbo.Deliveries (
                        OrderID, VehicleID, VehicleName, DeliveryPersonName, DeliveryPersonPhone,
                        VehicleNumber, VehicleType, DeliveryCharges,
                        ExpectedDeliveryDate, DeliveryTimeSlot, DeliveryStatus
                    )
                    OUTPUT INSERTED.DeliveryID
                    VALUES (
                        @OrderID, @VehicleID, @VehicleName, @DeliveryPersonName, @DeliveryPersonPhone,
                        @VehicleNumber, @VehicleType, @DeliveryCharges,
                        @ExpectedDeliveryDate, @DeliveryTimeSlot, @DeliveryStatus
                    );
                `);
            deliveryId = ins.recordset[0].DeliveryID;
        } else {
            const cur = delRes.recordset[0];
            deliveryId = cur.DeliveryID;
            prevDelStatus = cur.DeliveryStatus;

            await new sql.Request(transaction)
                .input('DeliveryID', sql.Int, deliveryId)
                .input('VehicleID', sql.Int, effVehicleId)
                .input('VehicleName', sql.NVarChar(100), effVehicleName)
                .input('DeliveryPersonName', sql.NVarChar(100), effDriverName)
                .input('DeliveryPersonPhone', sql.NVarChar(20), effDriverPhone)
                .input('VehicleNumber', sql.NVarChar(30), effVehicleNumber)
                .input('VehicleType', sql.NVarChar(50), effVehicleType)
                .input('DeliveryCharges', sql.Decimal(12, 2), nextCharge)
                .input('ExpectedDeliveryDate', sql.DateTime2, expectedDeliveryDate ? new Date(expectedDeliveryDate) : cur.ExpectedDeliveryDate)
                .input('DeliveryTimeSlot', sql.NVarChar(80), effTimeSlot)
                .input('DeliveryStatus', sql.NVarChar(30), nextDelStatus)
                .input('MarkDelivered', sql.Bit, nextDelStatus === 'Delivered' ? 1 : 0)
                .query(`
                    UPDATE dbo.Deliveries
                    SET VehicleID = @VehicleID,
                        VehicleName = @VehicleName,
                        DeliveryPersonName = @DeliveryPersonName,
                        DeliveryPersonPhone = @DeliveryPersonPhone,
                        VehicleNumber = @VehicleNumber,
                        VehicleType = @VehicleType,
                        DeliveryCharges = @DeliveryCharges,
                        ExpectedDeliveryDate = @ExpectedDeliveryDate,
                        DeliveryTimeSlot = @DeliveryTimeSlot,
                        DeliveryStatus = @DeliveryStatus,
                        ActualDeliveryDate = CASE WHEN @MarkDelivered = 1 AND ActualDeliveryDate IS NULL THEN SYSDATETIME() ELSE ActualDeliveryDate END
                    WHERE DeliveryID = @DeliveryID;
                `);
        }

        if (prevDelStatus !== nextDelStatus || remarks) {
            await new sql.Request(transaction)
                .input('DeliveryID', sql.Int, deliveryId)
                .input('PreviousStatus', sql.NVarChar(30), prevDelStatus)
                .input('NewStatus', sql.NVarChar(30), nextDelStatus)
                .input('Remarks', sql.NVarChar(300), remarks || `Delivery status: ${nextDelStatus}`)
                .query(`
                    INSERT INTO dbo.DeliveryStatusHistory (DeliveryID, PreviousStatus, NewStatus, Remarks)
                    VALUES (@DeliveryID, @PreviousStatus, @NewStatus, @Remarks);
                `);
        }

        // Sync Order totals & status if delivered
        const nextGrandTotal = Math.round((Number(order.Subtotal) + nextCharge) * 100) / 100;
        const syncOrderStatus =
            nextDelStatus === 'Delivered'
                ? 'Completed'
                : nextDelStatus === 'Dispatched' || nextDelStatus === 'In Transit'
                  ? 'Ready for Delivery'
                  : nextDelStatus === 'Preparing'
                    ? 'Processing'
                    : order.OrderStatus;

        await new sql.Request(transaction)
            .input('OrderID', sql.Int, orderId)
            .input('DeliveryCharges', sql.Decimal(14, 2), nextCharge)
            .input('GrandTotal', sql.Decimal(14, 2), nextGrandTotal)
            .input('OrderStatus', sql.NVarChar(30), syncOrderStatus)
            .query(`
                UPDATE dbo.Orders
                SET DeliveryCharges = @DeliveryCharges,
                    GrandTotal = @GrandTotal,
                    OrderStatus = @OrderStatus
                WHERE OrderID = @OrderID;
            `);

        await transaction.commit();
        transaction = null;

        return res.status(200).json({
            success: true,
            message: 'Delivery details updated successfully.',
        });
    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch {}
        }
        console.error('Update vendor delivery error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to update delivery details.',
        });
    }
};

// ==========================================
// VENDOR VEHICLES CRUD
// ==========================================
const getVendorVehicles = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) return res.status(404).json({ success: false, message: 'Vendor profile not found.' });

        const pool = await poolPromise;
        const result = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`
                SELECT
                    VehicleID AS vehicleId,
                    VendorID AS vendorId,
                    VehicleName AS vehicleName,
                    VehicleType AS vehicleType,
                    VehicleNumber AS vehicleNumber,
                    DriverName AS driverName,
                    DriverPhone AS driverPhone,
                    Capacity AS capacity,
                    IsAvailable AS isAvailable,
                    CreatedAt AS createdAt,
                    UpdatedAt AS updatedAt
                FROM dbo.VendorVehicles
                WHERE VendorID = @VendorID AND IsActive = 1
                ORDER BY VehicleID DESC;
            `);

        return res.status(200).json({
            success: true,
            vehicles: result.recordset || [],
        });
    } catch (error) {
        console.error('Get vendor vehicles error:', error);
        return res.status(500).json({ success: false, message: 'Unable to load vendor vehicles.' });
    }
};

const createVendorVehicle = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) return res.status(404).json({ success: false, message: 'Vendor profile not found.' });

        const {
            vehicleName,
            vehicleType,
            vehicleNumber,
            driverName,
            driverPhone,
            capacity,
            isAvailable = true,
        } = req.body || {};

        if (!vehicleName?.trim() || !vehicleType?.trim() || !vehicleNumber?.trim() || !driverName?.trim() || !driverPhone?.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Vehicle name, type, plate number, driver name, and driver phone are required.',
            });
        }

        const pool = await poolPromise;
        const ins = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .input('VehicleName', sql.NVarChar(100), vehicleName.trim())
            .input('VehicleType', sql.NVarChar(60), vehicleType.trim())
            .input('VehicleNumber', sql.NVarChar(40), vehicleNumber.trim().toUpperCase())
            .input('DriverName', sql.NVarChar(100), driverName.trim())
            .input('DriverPhone', sql.NVarChar(20), driverPhone.trim())
            .input('Capacity', sql.NVarChar(80), capacity?.trim() || null)
            .input('IsAvailable', sql.Bit, Boolean(isAvailable))
            .query(`
                INSERT INTO dbo.VendorVehicles (
                    VendorID, VehicleName, VehicleType, VehicleNumber, DriverName, DriverPhone, Capacity, IsAvailable, IsActive
                )
                OUTPUT INSERTED.VehicleID
                VALUES (@VendorID, @VehicleName, @VehicleType, @VehicleNumber, @DriverName, @DriverPhone, @Capacity, @IsAvailable, 1);
            `);

        return res.status(201).json({
            success: true,
            message: 'Delivery vehicle added successfully.',
            vehicleId: ins.recordset[0].VehicleID,
        });
    } catch (error) {
        console.error('Create vendor vehicle error:', error);
        return res.status(500).json({ success: false, message: 'Unable to add vehicle.' });
    }
};

const updateVendorVehicle = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) return res.status(404).json({ success: false, message: 'Vendor profile not found.' });

        const vehicleId = Number(req.params.vehicleId);
        const { vehicleName, vehicleType, vehicleNumber, driverName, driverPhone, capacity, isAvailable } = req.body || {};

        const pool = await poolPromise;
        const existRes = await pool.request()
            .input('VehicleID', sql.Int, vehicleId)
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`SELECT * FROM dbo.VendorVehicles WHERE VehicleID = @VehicleID AND VendorID = @VendorID AND IsActive = 1;`);
        const cur = existRes.recordset[0];
        if (!cur) return res.status(404).json({ success: false, message: 'Vehicle not found.' });

        await pool.request()
            .input('VehicleID', sql.Int, vehicleId)
            .input('VehicleName', sql.NVarChar(100), vehicleName?.trim() || cur.VehicleName)
            .input('VehicleType', sql.NVarChar(60), vehicleType?.trim() || cur.VehicleType)
            .input('VehicleNumber', sql.NVarChar(40), vehicleNumber ? vehicleNumber.trim().toUpperCase() : cur.VehicleNumber)
            .input('DriverName', sql.NVarChar(100), driverName?.trim() || cur.DriverName)
            .input('DriverPhone', sql.NVarChar(20), driverPhone?.trim() || cur.DriverPhone)
            .input('Capacity', sql.NVarChar(80), capacity !== undefined ? capacity?.trim() || null : cur.Capacity)
            .input('IsAvailable', sql.Bit, isAvailable !== undefined ? Boolean(isAvailable) : cur.IsAvailable)
            .query(`
                UPDATE dbo.VendorVehicles
                SET VehicleName = @VehicleName,
                    VehicleType = @VehicleType,
                    VehicleNumber = @VehicleNumber,
                    DriverName = @DriverName,
                    DriverPhone = @DriverPhone,
                    Capacity = @Capacity,
                    IsAvailable = @IsAvailable,
                    UpdatedAt = SYSDATETIME()
                WHERE VehicleID = @VehicleID;
            `);

        return res.status(200).json({ success: true, message: 'Vehicle updated successfully.' });
    } catch (error) {
        console.error('Update vendor vehicle error:', error);
        return res.status(500).json({ success: false, message: 'Unable to update vehicle.' });
    }
};

const deleteVendorVehicle = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) return res.status(404).json({ success: false, message: 'Vendor profile not found.' });

        const vehicleId = Number(req.params.vehicleId);
        const pool = await poolPromise;
        const del = await pool.request()
            .input('VehicleID', sql.Int, vehicleId)
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`
                UPDATE dbo.VendorVehicles
                SET IsActive = 0, UpdatedAt = SYSDATETIME()
                WHERE VehicleID = @VehicleID AND VendorID = @VendorID AND IsActive = 1;
                SELECT @@ROWCOUNT AS affected;
            `);

        if (!del.recordset[0]?.affected) {
            return res.status(404).json({ success: false, message: 'Vehicle not found.' });
        }
        return res.status(200).json({ success: true, message: 'Vehicle removed.' });
    } catch (error) {
        console.error('Delete vendor vehicle error:', error);
        return res.status(500).json({ success: false, message: 'Unable to remove vehicle.' });
    }
};

// ==========================================
// VENDOR LABOR RATES (DEHARI & THEKA) FOR REGISTERED CATEGORY
// ==========================================
const getWorkScopeForCategory = (categoryId) =>
    [1, 2, 3, 4, 5].includes(Number(categoryId)) ? 'GrayStructure' : 'Finishing';

const getVendorLaborRates = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) return res.status(404).json({ success: false, message: 'Vendor profile not found.' });

        const catId = vendor.PrimaryCategoryID;
        const defaultScope = getWorkScopeForCategory(catId);
        const pool = await poolPromise;

        const rRes = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .query(`
                SELECT
                    VLR.VendorLaborRateID AS vendorLaborRateId,
                    VLR.VendorID AS vendorId,
                    VLR.CategoryID AS categoryId,
                    MC.CategoryName AS categoryName,
                    VLR.WorkScope AS workScope,
                    VLR.DehariRatePerDay AS dehariRatePerDay,
                    VLR.DehariHelperRatePerDay AS dehariHelperRatePerDay,
                    VLR.ThekaRatePerSqFt AS thekaRatePerSqFt,
                    VLR.ThekaUnitLabel AS thekaUnitLabel,
                    VLR.Notes AS notes,
                    VLR.IsAvailable AS isAvailable,
                    VLR.UpdatedAt AS updatedAt
                FROM dbo.VendorLaborRates VLR
                INNER JOIN dbo.MaterialCategories MC ON MC.CategoryID = VLR.CategoryID
                WHERE VLR.VendorID = @VendorID
                ORDER BY VLR.WorkScope;
            `);

        return res.status(200).json({
            success: true,
            primaryCategoryId: catId || null,
            primaryCategoryName: vendor.PrimaryCategoryName || null,
            defaultWorkScope: defaultScope,
            laborRates: rRes.recordset || [],
        });
    } catch (error) {
        console.error('Get vendor labor rates error:', error);
        return res.status(500).json({ success: false, message: 'Unable to load labor rates.' });
    }
};

const upsertVendorLaborRates = async (req, res) => {
    try {
        const vendor = await getVendorProfileRow(req.user.userId);
        if (!vendor) return res.status(404).json({ success: false, message: 'Vendor profile not found.' });
        if (!vendor.PrimaryCategoryID) {
            return res.status(400).json({
                success: false,
                message: 'Vendor account has no assigned primary category.',
            });
        }

        const workScope = getWorkScopeForCategory(vendor.PrimaryCategoryID);
        const {
            dehariRatePerDay,
            dehariHelperRatePerDay = 0,
            thekaRatePerSqFt,
            thekaUnitLabel = 'sq ft',
            notes = '',
            isAvailable = true,
        } = req.body || {};

        const dehari = Number(dehariRatePerDay);
        const helper = Number(dehariHelperRatePerDay || 0);
        const theka = Number(thekaRatePerSqFt);

        if (!Number.isFinite(dehari) || dehari < 0 || !Number.isFinite(helper) || helper < 0 || !Number.isFinite(theka) || theka < 0) {
            return res.status(400).json({
                success: false,
                message: 'Dehari and Theka rates must be valid non-negative numbers.',
            });
        }

        const pool = await poolPromise;
        const exist = await pool.request()
            .input('VendorID', sql.Int, vendor.VendorID)
            .input('CategoryID', sql.Int, vendor.PrimaryCategoryID)
            .input('WorkScope', sql.NVarChar(20), workScope)
            .query(`
                SELECT VendorLaborRateID
                FROM dbo.VendorLaborRates
                WHERE VendorID = @VendorID AND CategoryID = @CategoryID AND WorkScope = @WorkScope;
            `);

        if (exist.recordset.length > 0) {
            await pool.request()
                .input('VendorLaborRateID', sql.Int, exist.recordset[0].VendorLaborRateID)
                .input('DehariRatePerDay', sql.Decimal(12, 2), dehari)
                .input('DehariHelperRatePerDay', sql.Decimal(12, 2), helper)
                .input('ThekaRatePerSqFt', sql.Decimal(12, 2), theka)
                .input('ThekaUnitLabel', sql.NVarChar(40), String(thekaUnitLabel || 'sq ft').trim())
                .input('Notes', sql.NVarChar(300), notes ? String(notes).trim() : null)
                .input('IsAvailable', sql.Bit, Boolean(isAvailable))
                .query(`
                    UPDATE dbo.VendorLaborRates
                    SET DehariRatePerDay = @DehariRatePerDay,
                        DehariHelperRatePerDay = @DehariHelperRatePerDay,
                        ThekaRatePerSqFt = @ThekaRatePerSqFt,
                        ThekaUnitLabel = @ThekaUnitLabel,
                        Notes = @Notes,
                        IsAvailable = @IsAvailable,
                        UpdatedAt = SYSDATETIME()
                    WHERE VendorLaborRateID = @VendorLaborRateID;
                `);
        } else {
            await pool.request()
                .input('VendorID', sql.Int, vendor.VendorID)
                .input('CategoryID', sql.Int, vendor.PrimaryCategoryID)
                .input('WorkScope', sql.NVarChar(20), workScope)
                .input('DehariRatePerDay', sql.Decimal(12, 2), dehari)
                .input('DehariHelperRatePerDay', sql.Decimal(12, 2), helper)
                .input('ThekaRatePerSqFt', sql.Decimal(12, 2), theka)
                .input('ThekaUnitLabel', sql.NVarChar(40), String(thekaUnitLabel || 'sq ft').trim())
                .input('Notes', sql.NVarChar(300), notes ? String(notes).trim() : null)
                .input('IsAvailable', sql.Bit, Boolean(isAvailable))
                .query(`
                    INSERT INTO dbo.VendorLaborRates (
                        VendorID, CategoryID, WorkScope, DehariRatePerDay, DehariHelperRatePerDay,
                        ThekaRatePerSqFt, ThekaUnitLabel, Notes, IsAvailable
                    )
                    VALUES (
                        @VendorID, @CategoryID, @WorkScope, @DehariRatePerDay, @DehariHelperRatePerDay,
                        @ThekaRatePerSqFt, @ThekaUnitLabel, @Notes, @IsAvailable
                    );
                `);
        }

        return res.status(200).json({
            success: true,
            message: `${vendor.PrimaryCategoryName || 'Category'} Dehari & Theka rates saved successfully.`,
            workScope,
        });
    } catch (error) {
        console.error('Upsert vendor labor rates error:', error);
        return res.status(500).json({ success: false, message: 'Unable to save labor rates.' });
    }
};

module.exports = {
    getVendorDashboard,
    getVendorProfile,
    updateVendorProfile,
    getVendorCatalog,
    getVendorMaterials,
    upsertVendorMaterial,
    updateVendorMaterial,
    bulkUpdateVendorMaterials,
    getVendorOrders,
    getVendorOrderDetails,
    updateVendorOrderStatus,
    updateVendorDelivery,
    getVendorVehicles,
    createVendorVehicle,
    updateVendorVehicle,
    deleteVendorVehicle,
    getVendorLaborRates,
    upsertVendorLaborRates,
};
