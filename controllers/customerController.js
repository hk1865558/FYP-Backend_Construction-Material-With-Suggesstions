const { sql, poolPromise } = require('../config/db');
const { generateOrRefreshProjectBill } = require('../services/customerBoqService');

const getCustomerProfileRow = async (userId) => {
    const pool = await poolPromise;
    const res = await pool.request()
        .input('UserID', sql.Int, userId)
        .query(`
            SELECT
                CP.CustomerID,
                CP.UserID,
                CP.City,
                CP.Address,
                CP.Latitude,
                CP.Longitude,
                U.FullName,
                U.Email,
                U.Phone
            FROM dbo.CustomerProfiles CP
            INNER JOIN dbo.Users U ON U.UserID = CP.UserID
            WHERE CP.UserID = @UserID AND U.IsActive = 1;
        `);
    return res.recordset[0] || null;
};

// ==========================================
// CUSTOMER DASHBOARD
// GET /api/customer/dashboard
// ==========================================
const getDashboard = async (req, res) => {
    try {
        const userId = Number(req.user?.userId);
        if (!Number.isInteger(userId) || userId <= 0) {
            return res.status(401).json({
                success: false,
                message: 'Invalid authentication. Please login again.',
            });
        }

        const pool = await poolPromise;

        const result = await pool.request()
            .input('UserID', sql.Int, userId)
            .query(`
                SELECT TOP (4)
                    U.UserID AS userId,
                    U.FullName AS fullName,
                    U.Email AS email,
                    U.Phone AS phone,
                    CP.CustomerID AS customerId,
                    CP.City AS city,
                    CP.Address AS address,

                    PR.ProjectID AS projectId,
                    PR.ProjectName AS projectName,
                    PR.ProjectStatus AS projectStatus,
                    PR.CreatedAt AS createdAt,
                    PR.UpdatedAt AS updatedAt,

                    HD.DesignID AS designId,
                    HD.DesignName AS designName,

                    ISNULL(F.TotalFloors, 0) AS totalFloors,
                    PS.PlotName AS plotName,
                    PS.AreaSqFt AS areaSqFt,
                    LatestBOQ.TotalEstimatedCost AS estimatedCost,
                    VP.ShopName AS suggestedVendorName
                FROM dbo.Users U
                INNER JOIN dbo.CustomerProfiles CP ON CP.UserID = U.UserID
                LEFT JOIN dbo.CustomerProjects PR ON PR.CustomerID = CP.CustomerID
                LEFT JOIN dbo.HouseDesigns HD ON HD.DesignID = PR.DesignID
                LEFT JOIN dbo.PlotDimensions PD ON PD.DimensionID = HD.DimensionID
                LEFT JOIN dbo.PlotSizes PS ON PS.PlotSizeID = PD.PlotSizeID
                OUTER APPLY (
                    SELECT COUNT(*) AS TotalFloors
                    FROM dbo.DesignFloors DF
                    WHERE DF.DesignID = HD.DesignID
                ) F
                OUTER APPLY (
                    SELECT TOP 1 BV.TotalEstimatedCost, BV.SuggestedVendorID
                    FROM dbo.BOQVersions BV
                    WHERE BV.ProjectID = PR.ProjectID
                    ORDER BY BV.BOQNumber DESC, BV.BOQVersionID DESC
                ) LatestBOQ
                LEFT JOIN dbo.VendorProfiles VP ON VP.VendorID = LatestBOQ.SuggestedVendorID
                WHERE U.UserID = @UserID AND U.IsActive = 1
                ORDER BY PR.UpdatedAt DESC, PR.ProjectID DESC;
            `);

        const records = result.recordset || [];
        if (records.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Customer profile was not found.',
            });
        }

        const customer = {
            userId: records[0].userId,
            fullName: records[0].fullName,
            email: records[0].email,
            phone: records[0].phone,
            customerId: records[0].customerId,
            city: records[0].city,
            address: records[0].address,
        };

        const projects = records
            .filter((item) => item.projectId !== null)
            .map((item) => ({
                projectId: item.projectId,
                projectName: item.projectName,
                projectStatus: item.projectStatus,
                designId: item.designId,
                designName: item.designName,
                totalFloors: item.totalFloors,
                plotName: item.plotName,
                areaSqFt: item.areaSqFt,
                estimatedCost: item.estimatedCost != null ? Number(item.estimatedCost) : null,
                suggestedVendorName: item.suggestedVendorName || null,
                createdAt: item.createdAt,
                updatedAt: item.updatedAt,
            }));

        return res.status(200).json({
            success: true,
            message: 'Customer dashboard retrieved successfully.',
            customer,
            projects,
        });
    } catch (error) {
        console.error('Customer dashboard error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to load customer dashboard. Please try again.',
        });
    }
};

// ==========================================
// CUSTOMER PROFILE
// ==========================================
const getCustomerProfile = async (req, res) => {
    try {
        const customer = await getCustomerProfileRow(req.user.userId);
        if (!customer) {
            return res.status(404).json({
                success: false,
                message: 'Customer profile not found.',
            });
        }

        return res.status(200).json({
            success: true,
            profile: {
                customerId: customer.CustomerID,
                userId: customer.UserID,
                fullName: customer.FullName,
                email: customer.Email,
                phone: customer.Phone,
                city: customer.City,
                address: customer.Address,
                latitude: customer.Latitude != null ? Number(customer.Latitude) : null,
                longitude: customer.Longitude != null ? Number(customer.Longitude) : null,
            },
        });
    } catch (error) {
        console.error('Get customer profile error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to load customer profile.',
        });
    }
};

const updateCustomerProfile = async (req, res) => {
    try {
        const customer = await getCustomerProfileRow(req.user.userId);
        if (!customer) {
            return res.status(404).json({
                success: false,
                message: 'Customer profile not found.',
            });
        }

        const { fullName, phone, city, address, latitude, longitude } = req.body || {};
        const pool = await poolPromise;

        if (fullName || phone !== undefined) {
            await pool.request()
                .input('UserID', sql.Int, req.user.userId)
                .input('FullName', sql.NVarChar(100), String(fullName || customer.FullName).trim())
                .input('Phone', sql.NVarChar(20), phone !== undefined ? String(phone || '').trim() || null : customer.Phone)
                .query(`
                    UPDATE dbo.Users
                    SET FullName = @FullName,
                        Phone = @Phone
                    WHERE UserID = @UserID;
                `);
        }

        await pool.request()
            .input('CustomerID', sql.Int, customer.CustomerID)
            .input('City', sql.NVarChar(100), city !== undefined ? String(city || '').trim() || null : customer.City)
            .input('Address', sql.NVarChar(300), address !== undefined ? String(address || '').trim() || null : customer.Address)
            .input('Latitude', sql.Decimal(9, 6), latitude !== undefined && latitude !== '' && latitude !== null ? Number(latitude) : customer.Latitude)
            .input('Longitude', sql.Decimal(9, 6), longitude !== undefined && longitude !== '' && longitude !== null ? Number(longitude) : customer.Longitude)
            .query(`
                UPDATE dbo.CustomerProfiles
                SET City = @City,
                    Address = @Address,
                    Latitude = @Latitude,
                    Longitude = @Longitude
                WHERE CustomerID = @CustomerID;
            `);

        return res.status(200).json({
            success: true,
            message: 'Profile updated successfully.',
        });
    } catch (error) {
        console.error('Update customer profile error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to update customer profile.',
        });
    }
};

// ==========================================
// PLOT OPTIONS & DESIGN GALLERY
// ==========================================
const getCustomerPlotOptions = async (req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request().query(`
            SELECT
                ps.PlotSizeID,
                ps.PlotName,
                ps.AreaSqFt,
                pd.DimensionID,
                pd.Length,
                pd.Width
            FROM dbo.PlotSizes ps
            INNER JOIN dbo.PlotDimensions pd ON ps.PlotSizeID = pd.PlotSizeID
            ORDER BY ps.PlotSizeID, pd.DimensionID
        `);

        const plotSizesMap = new Map();
        result.recordset.forEach((row) => {
            if (!plotSizesMap.has(row.PlotSizeID)) {
                plotSizesMap.set(row.PlotSizeID, {
                    plotSizeId: row.PlotSizeID,
                    plotName: row.PlotName,
                    areaSqFt: row.AreaSqFt,
                    dimensions: [],
                });
            }
            plotSizesMap.get(row.PlotSizeID).dimensions.push({
                dimensionId: row.DimensionID,
                length: Number(row.Length),
                width: Number(row.Width),
                label: `${Number(row.Length)} × ${Number(row.Width)} ft`,
            });
        });

        return res.status(200).json({
            success: true,
            plotSizes: Array.from(plotSizesMap.values()),
        });
    } catch (error) {
        console.error('Get customer plot options error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve plot sizes and dimensions.',
        });
    }
};

const getCustomerDesigns = async (req, res) => {
    try {
        const dimensionId = Number(req.query.dimensionId);
        if (!Number.isInteger(dimensionId) || dimensionId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'A valid dimension ID is required.',
            });
        }

        const pool = await poolPromise;
        const result = await pool.request()
            .input('DimensionID', sql.Int, dimensionId)
            .query(`
                SELECT
                    HD.DesignID AS designId,
                    HD.DesignName AS designName,
                    HD.Description AS description,
                    HD.DimensionID AS dimensionId,
                    PS.PlotName AS plotName,
                    PS.AreaSqFt AS areaSqFt,
                    PD.Length AS length,
                    PD.Width AS width,
                    ISNULL(F.TotalFloors, 0) AS totalFloors,
                    Preview.FileID AS previewFileId,
                    Preview.FileName AS previewFileName,
                    Preview.FileType AS previewFileType
                FROM dbo.HouseDesigns HD
                INNER JOIN dbo.PlotDimensions PD ON PD.DimensionID = HD.DimensionID
                INNER JOIN dbo.PlotSizes PS ON PS.PlotSizeID = PD.PlotSizeID
                OUTER APPLY (
                    SELECT COUNT(*) AS TotalFloors
                    FROM dbo.DesignFloors DF
                    WHERE DF.DesignID = HD.DesignID
                ) F
                OUTER APPLY (
                    SELECT TOP 1 DFI.FileID, DFI.FileName, DFI.FileType
                    FROM dbo.DesignFiles DFI
                    WHERE DFI.DesignID = HD.DesignID
                      AND DFI.FileType LIKE 'image/%'
                      AND DFI.FilePurpose IN ('FrontElevation', 'FloorPlan', 'Other')
                    ORDER BY
                        CASE DFI.FilePurpose
                            WHEN 'FrontElevation' THEN 1
                            WHEN 'FloorPlan' THEN 2
                            WHEN 'Other' THEN 3
                            ELSE 4
                        END,
                        CASE WHEN DFI.FilePurpose = 'FloorPlan' AND DFI.FloorNumber = 0 THEN 0 ELSE 1 END,
                        DFI.UploadedAt DESC,
                        DFI.FileID DESC
                ) Preview
                WHERE HD.DimensionID = @DimensionID
                  AND HD.IsPublished = 1
                ORDER BY HD.CreatedAt DESC, HD.DesignID DESC;
            `);

        return res.status(200).json({
            success: true,
            message: 'Customer designs retrieved successfully.',
            dimensionId,
            totalDesigns: result.recordset.length,
            designs: result.recordset,
        });
    } catch (error) {
        console.error('Get customer designs error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve customer designs.',
        });
    }
};

// ==========================================
// CUSTOMER DESIGN DETAILS (BEFORE SELECT/CUSTOMIZE)
// GET /api/customer/designs/:designId
// ==========================================
const getCustomerDesignDetails = async (req, res) => {
    try {
        const designId = Number(req.params.designId);
        if (!Number.isInteger(designId) || designId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design ID.',
            });
        }

        const pool = await poolPromise;
        const result = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    HD.DesignID AS designId,
                    HD.DesignName AS designName,
                    HD.Description AS description,
                    HD.DimensionID AS dimensionId,
                    HD.CreatedAt AS createdAt,
                    PS.PlotName AS plotName,
                    PS.AreaSqFt AS areaSqFt,
                    PD.Length AS length,
                    PD.Width AS width,
                    U.FullName AS architectName
                FROM dbo.HouseDesigns HD
                INNER JOIN dbo.PlotDimensions PD ON PD.DimensionID = HD.DimensionID
                INNER JOIN dbo.PlotSizes PS ON PS.PlotSizeID = PD.PlotSizeID
                INNER JOIN dbo.ArchitectProfiles AP ON AP.ArchitectID = HD.ArchitectID
                INNER JOIN dbo.Users U ON U.UserID = AP.UserID
                WHERE HD.DesignID = @DesignID AND HD.IsPublished = 1;

                SELECT FloorID AS floorId, FloorName AS floorName, FloorNumber AS floorNumber, WallHeight AS wallHeight, NormalWallThickness AS normalWallThickness
                FROM dbo.DesignFloors
                WHERE DesignID = @DesignID
                ORDER BY FloorNumber;

                SELECT DR.RoomID AS roomId, DR.FloorID AS floorId, DF.FloorNumber AS floorNumber, DR.RoomName AS roomName, DR.RoomType AS roomType, DR.Length AS length, DR.Width AS width
                FROM dbo.DesignRooms DR
                INNER JOIN dbo.DesignFloors DF ON DF.FloorID = DR.FloorID
                WHERE DF.DesignID = @DesignID
                ORDER BY DF.FloorNumber, DR.RoomID;

                SELECT DBI.BOQItemID AS boqItemId, DBI.FloorID AS floorId, DF.FloorNumber AS floorNumber, DBI.MaterialName AS materialName, DBI.RequiredQuantity AS requiredQuantity, DBI.Unit AS unit
                FROM dbo.DesignBOQItems DBI
                INNER JOIN dbo.DesignFloors DF ON DF.FloorID = DBI.FloorID
                WHERE DF.DesignID = @DesignID
                ORDER BY DF.FloorNumber, DBI.BOQItemID;

                SELECT DFBI.FinishingBOQItemID AS finishingBoqItemId, DFBI.FloorID AS floorId, DF.FloorNumber AS floorNumber, DFBI.MaterialName AS materialName, DFBI.WorkCategory AS workCategory, DFBI.RequiredQuantity AS requiredQuantity, DFBI.Unit AS unit
                FROM dbo.DesignFinishingBOQItems DFBI
                INNER JOIN dbo.DesignFloors DF ON DF.FloorID = DFBI.FloorID
                WHERE DFBI.DesignID = @DesignID
                ORDER BY DF.FloorNumber, DFBI.WorkCategory;

                SELECT DRS.RoofSlabID AS roofSlabId, DRS.FloorID AS floorId, DF.FloorNumber AS floorNumber, DRS.Length AS length, DRS.Width AS width, DRS.SteelDiameter AS steelDiameter, DRS.SlabThickness AS slabThickness, DRS.SteelSpacing AS steelSpacing
                FROM dbo.DesignRoofSlabs DRS
                INNER JOIN dbo.DesignFloors DF ON DF.FloorID = DRS.FloorID
                WHERE DF.DesignID = @DesignID;

                SELECT FileID AS fileId, FileName AS fileName, FileType AS fileType, FilePurpose AS filePurpose, FloorNumber AS floorNumber, UploadedAt AS uploadedAt
                FROM dbo.DesignFiles
                WHERE DesignID = @DesignID
                ORDER BY FileID ASC;
            `);

        const design = result.recordsets[0][0];
        if (!design) {
            return res.status(404).json({
                success: false,
                message: 'Published house design not found.',
            });
        }

        return res.status(200).json({
            success: true,
            design,
            floors: result.recordsets[1] || [],
            rooms: result.recordsets[2] || [],
            boqItems: result.recordsets[3] || [],
            finishingBoqItems: result.recordsets[4] || [],
            roofSlabs: result.recordsets[5] || [],
            files: result.recordsets[6] || [],
        });
    } catch (error) {
        console.error('Get customer design details error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve design details.',
        });
    }
};

const getCustomerDesignFile = async (req, res) => {
    try {
        const fileId = Number(req.params.fileId);
        if (!Number.isInteger(fileId) || fileId <= 0) {
            return res.status(400).json({ success: false, message: 'Invalid file ID.' });
        }

        const result = await (await poolPromise).request()
            .input('FileID', sql.Int, fileId)
            .query(`
                SELECT DFI.FileID, DFI.FileName, DFI.FileType, DFI.FileData
                FROM dbo.DesignFiles DFI
                INNER JOIN dbo.HouseDesigns HD ON HD.DesignID = DFI.DesignID
                WHERE DFI.FileID = @FileID AND HD.IsPublished = 1 AND DFI.FileType LIKE 'image/%';
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({ success: false, message: 'Image not found or unavailable.' });
        }

        const file = result.recordset[0];
        const isInline = req.query.inline === 'true';

        res.setHeader('Content-Type', file.FileType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader(
            'Content-Disposition',
            `${isInline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.FileName)}`
        );
        res.setHeader('Content-Length', file.FileData.length);
        res.setHeader('Cache-Control', 'private, no-store');

        return res.status(200).send(file.FileData);
    } catch (error) {
        console.error('Get customer design image error:', error);
        return res.status(500).json({ success: false, message: 'Unable to retrieve design image.' });
    }
};

// ==========================================
// MATERIAL CATALOG FOR QUALITY SELECTION
// GET /api/customer/materials
// ==========================================
const getMaterialCatalog = async (req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request().query(`
            SELECT
                M.MaterialID AS materialId,
                M.CategoryID AS categoryId,
                MC.CategoryName AS categoryName,
                M.MaterialName AS materialName,
                M.Specification AS specification,
                M.Unit AS unit,
                M.Description AS description
            FROM dbo.Materials M
            INNER JOIN dbo.MaterialCategories MC ON MC.CategoryID = M.CategoryID
            WHERE M.IsActive = 1
            ORDER BY MC.CategoryID, M.MaterialID;

            SELECT
                MQ.QualityID AS qualityId,
                MQ.MaterialID AS materialId,
                MQ.QualityName AS qualityName,
                MQ.QualityDescription AS qualityDescription
            FROM dbo.MaterialQualities MQ
            WHERE MQ.IsActive = 1
            ORDER BY MQ.MaterialID, MQ.QualityName;
        `);

        const qualitiesByMat = new Map();
        for (const q of result.recordsets[1] || []) {
            if (!qualitiesByMat.has(q.materialId)) qualitiesByMat.set(q.materialId, []);
            qualitiesByMat.get(q.materialId).push(q);
        }

        const materials = (result.recordsets[0] || []).map((m) => ({
            ...m,
            qualities: qualitiesByMat.get(m.materialId) || [],
        }));

        return res.status(200).json({
            success: true,
            materials,
        });
    } catch (error) {
        console.error('Get material catalog error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve material catalog.',
        });
    }
};

// ==========================================
// CREATE CUSTOMER PROJECT FROM DESIGN
// POST /api/customer/projects
// ==========================================
const createCustomerProject = async (req, res) => {
    let transaction;
    try {
        const customer = await getCustomerProfileRow(req.user.userId);
        if (!customer) {
            return res.status(404).json({ success: false, message: 'Customer profile not found.' });
        }

        const designId = Number(req.body?.designId);
        const mode = req.body?.mode === 'customize' ? 'customize' : 'select';
        if (!Number.isInteger(designId) || designId <= 0) {
            return res.status(400).json({ success: false, message: 'A valid designId is required.' });
        }

        const pool = await poolPromise;

        const designRes = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT DesignID, DesignName
                FROM dbo.HouseDesigns
                WHERE DesignID = @DesignID AND IsPublished = 1;
            `);

        if (designRes.recordset.length === 0) {
            return res.status(404).json({ success: false, message: 'Published house design not found.' });
        }

        const design = designRes.recordset[0];
        const projectName = String(req.body?.projectName || `${design.DesignName} Project`).trim().slice(0, 150);

        // Fetch design graph
        const graphRes = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT * FROM dbo.DesignFloors WHERE DesignID = @DesignID ORDER BY FloorNumber;
                SELECT DR.* FROM dbo.DesignRooms DR INNER JOIN dbo.DesignFloors DF ON DF.FloorID = DR.FloorID WHERE DF.DesignID = @DesignID;
                SELECT DW.* FROM dbo.DesignWalls DW INNER JOIN dbo.DesignFloors DF ON DF.FloorID = DW.FloorID WHERE DF.DesignID = @DesignID;
                SELECT DRW.* FROM dbo.DesignRoomWalls DRW INNER JOIN dbo.DesignRooms DR ON DR.RoomID = DRW.RoomID INNER JOIN dbo.DesignFloors DF ON DF.FloorID = DR.FloorID WHERE DF.DesignID = @DesignID;
                SELECT DO.* FROM dbo.DesignOpenings DO INNER JOIN dbo.DesignWalls DW ON DW.WallID = DO.WallID INNER JOIN dbo.DesignFloors DF ON DF.FloorID = DW.FloorID WHERE DF.DesignID = @DesignID;
                SELECT DRS.* FROM dbo.DesignRoofSlabs DRS INNER JOIN dbo.DesignFloors DF ON DF.FloorID = DRS.FloorID WHERE DF.DesignID = @DesignID;
                SELECT * FROM dbo.DesignRoomFinishing WHERE DesignID = @DesignID;
                SELECT * FROM dbo.DesignRoomElectricalFittings WHERE DesignID = @DesignID;
                SELECT * FROM dbo.DesignRoomBathroomKitchenFittings WHERE DesignID = @DesignID;
                SELECT M.MaterialID, MQ.QualityID FROM dbo.Materials M INNER JOIN dbo.MaterialQualities MQ ON MQ.MaterialID = M.MaterialID WHERE MQ.QualityName = 'Class A' AND M.IsActive = 1;
                SELECT C.* FROM dbo.DesignSharedWallConnections C INNER JOIN dbo.DesignRooms R ON R.RoomID = C.Room1ID INNER JOIN dbo.DesignFloors DF ON DF.FloorID = R.FloorID WHERE DF.DesignID = @DesignID;
            `);

        const [dFloors, dRooms, dWalls, dRoomWalls, dOpenings, dSlabs, dFinishing, dElec, dBath, defaultQualities, dSharedConns] =
            graphRes.recordsets;

        transaction = new sql.Transaction(pool);
        await transaction.begin();

        const pIns = await new sql.Request(transaction)
            .input('CustomerID', sql.Int, customer.CustomerID)
            .input('DesignID', sql.Int, designId)
            .input('ProjectName', sql.NVarChar(150), projectName)
            .input('ProjectStatus', sql.NVarChar(30), 'In Progress')
            .query(`
                INSERT INTO dbo.CustomerProjects (CustomerID, DesignID, ProjectName, ProjectStatus)
                OUTPUT INSERTED.ProjectID
                VALUES (@CustomerID, @DesignID, @ProjectName, @ProjectStatus);
            `);
        const projectId = pIns.recordset[0].ProjectID;

        const vIns = await new sql.Request(transaction)
            .input('ProjectID', sql.Int, projectId)
            .input('VersionNumber', sql.Int, 1)
            .input('VersionDescription', sql.NVarChar(300), mode === 'customize' ? 'Customized Plan v1' : 'Selected Design v1')
            .query(`
                INSERT INTO dbo.DesignVersions (ProjectID, VersionNumber, VersionDescription)
                OUTPUT INSERTED.VersionID
                VALUES (@ProjectID, @VersionNumber, @VersionDescription);
            `);
        const versionId = vIns.recordset[0].VersionID;

        const floorIdMap = new Map();
        const roomIdMap = new Map();
        const wallIdMap = new Map();

        for (const df of dFloors) {
            const fIns = await new sql.Request(transaction)
                .input('VersionID', sql.Int, versionId)
                .input('OriginalFloorID', sql.Int, df.FloorID)
                .input('FloorName', sql.NVarChar(50), df.FloorName)
                .input('FloorNumber', sql.Int, df.FloorNumber)
                .input('WallHeight', sql.Decimal(8, 2), df.WallHeight)
                .input('NormalWallThickness', sql.Decimal(5, 2), df.NormalWallThickness)
                .query(`
                    INSERT INTO dbo.ProjectFloors (VersionID, OriginalFloorID, FloorName, FloorNumber, WallHeight, NormalWallThickness)
                    OUTPUT INSERTED.ProjectFloorID
                    VALUES (@VersionID, @OriginalFloorID, @FloorName, @FloorNumber, @WallHeight, @NormalWallThickness);
                `);
            floorIdMap.set(df.FloorID, fIns.recordset[0].ProjectFloorID);
        }

        for (const dr of dRooms) {
            const pFloorId = floorIdMap.get(dr.FloorID);
            if (!pFloorId) continue;
            const rIns = await new sql.Request(transaction)
                .input('ProjectFloorID', sql.Int, pFloorId)
                .input('OriginalRoomID', sql.Int, dr.RoomID)
                .input('RoomName', sql.NVarChar(100), dr.RoomName)
                .input('RoomType', sql.NVarChar(50), dr.RoomType)
                .input('Length', sql.Decimal(8, 2), dr.Length)
                .input('Width', sql.Decimal(8, 2), dr.Width)
                .query(`
                    INSERT INTO dbo.ProjectRooms (ProjectFloorID, OriginalRoomID, RoomName, RoomType, Length, Width, IsActive)
                    OUTPUT INSERTED.ProjectRoomID
                    VALUES (@ProjectFloorID, @OriginalRoomID, @RoomName, @RoomType, @Length, @Width, 1);
                `);
            roomIdMap.set(dr.RoomID, rIns.recordset[0].ProjectRoomID);
        }

        for (const dw of dWalls) {
            const pFloorId = floorIdMap.get(dw.FloorID);
            if (!pFloorId) continue;
            const wIns = await new sql.Request(transaction)
                .input('ProjectFloorID', sql.Int, pFloorId)
                .input('OriginalWallID', sql.Int, dw.WallID)
                .input('WallName', sql.NVarChar(100), dw.WallName)
                .input('Length', sql.Decimal(8, 2), dw.Length)
                .input('Height', sql.Decimal(8, 2), dw.Height)
                .input('Thickness', sql.Decimal(5, 2), dw.Thickness)
                .input('SharedThickness', sql.Decimal(5, 2), dw.SharedThickness ?? null)
                .query(`
                    INSERT INTO dbo.ProjectWalls (ProjectFloorID, OriginalWallID, WallName, Length, Height, Thickness, SharedThickness, IsActive)
                    OUTPUT INSERTED.ProjectWallID
                    VALUES (@ProjectFloorID, @OriginalWallID, @WallName, @Length, @Height, @Thickness, @SharedThickness, 1);
                `);
            wallIdMap.set(dw.WallID, wIns.recordset[0].ProjectWallID);
        }

        for (const drw of dRoomWalls) {
            const pRoomId = roomIdMap.get(drw.RoomID);
            const pWallId = wallIdMap.get(drw.WallID);
            if (!pRoomId || !pWallId) continue;
            await new sql.Request(transaction)
                .input('ProjectRoomID', sql.Int, pRoomId)
                .input('ProjectWallID', sql.Int, pWallId)
                .input('WallCode', sql.NVarChar(10), drw.WallCode || null)
                .input('SharedLength', sql.Decimal(8, 2), drw.SharedLength ?? null)
                .input('IsOpen', sql.Bit, Boolean(drw.IsOpen))
                .query(`
                    IF NOT EXISTS (SELECT 1 FROM dbo.ProjectRoomWalls WHERE ProjectRoomID = @ProjectRoomID AND ProjectWallID = @ProjectWallID)
                    INSERT INTO dbo.ProjectRoomWalls (ProjectRoomID, ProjectWallID, WallCode, SharedLength, IsOpen)
                    VALUES (@ProjectRoomID, @ProjectWallID, @WallCode, @SharedLength, @IsOpen);
                `);
        }

        for (const sc of dSharedConns || []) {
            const r1 = roomIdMap.get(sc.Room1ID);
            const w1 = wallIdMap.get(sc.Wall1ID);
            const r2 = roomIdMap.get(sc.Room2ID);
            const w2 = wallIdMap.get(sc.Wall2ID);
            if (!r1 || !w1 || !r2 || !w2) continue;
            await new sql.Request(transaction)
                .input('VersionID', sql.Int, versionId)
                .input('Room1ID', sql.Int, r1)
                .input('Wall1ID', sql.Int, w1)
                .input('Room2ID', sql.Int, r2)
                .input('Wall2ID', sql.Int, w2)
                .input('Room1SharedLength', sql.Decimal(8, 2), sc.Room1SharedLength ?? null)
                .input('Room1IsOpen', sql.Bit, Boolean(sc.Room1IsOpen))
                .input('Room2SharedLength', sql.Decimal(8, 2), sc.Room2SharedLength ?? null)
                .input('Room2IsOpen', sql.Bit, Boolean(sc.Room2IsOpen))
                .query(`
                    INSERT INTO dbo.ProjectSharedWallConnections (
                        VersionID, Room1ID, Wall1ID, Room2ID, Wall2ID,
                        Room1SharedLength, Room1IsOpen, Room2SharedLength, Room2IsOpen
                    )
                    VALUES (
                        @VersionID, @Room1ID, @Wall1ID, @Room2ID, @Wall2ID,
                        @Room1SharedLength, @Room1IsOpen, @Room2SharedLength, @Room2IsOpen
                    );
                `);
        }

        for (const dop of dOpenings) {
            const pWallId = wallIdMap.get(dop.WallID);
            if (!pWallId) continue;
            await new sql.Request(transaction)
                .input('ProjectWallID', sql.Int, pWallId)
                .input('OriginalOpeningID', sql.Int, dop.OpeningID)
                .input('OpeningType', sql.NVarChar(30), dop.OpeningType)
                .input('OpeningName', sql.NVarChar(100), dop.OpeningName)
                .input('Width', sql.Decimal(8, 2), dop.Width)
                .input('Height', sql.Decimal(8, 2), dop.Height)
                .input('Position', sql.Decimal(8, 2), dop.Position)
                .query(`
                    INSERT INTO dbo.ProjectOpenings (ProjectWallID, OriginalOpeningID, OpeningType, OpeningName, Width, Height, Position, IsActive)
                    VALUES (@ProjectWallID, @OriginalOpeningID, @OpeningType, @OpeningName, @Width, @Height, @Position, 1);
                `);
        }

        for (const rs of dSlabs) {
            const pFloorId = floorIdMap.get(rs.FloorID);
            if (!pFloorId) continue;
            await new sql.Request(transaction)
                .input('ProjectFloorID', sql.Int, pFloorId)
                .input('Length', sql.Decimal(10, 2), rs.Length)
                .input('Width', sql.Decimal(10, 2), rs.Width)
                .input('SteelDiameter', sql.Int, rs.SteelDiameter)
                .input('SlabThickness', sql.Decimal(5, 2), rs.SlabThickness)
                .input('SteelSpacing', sql.Decimal(5, 2), rs.SteelSpacing)
                .query(`
                    INSERT INTO dbo.ProjectRoofSlabs (ProjectFloorID, Length, Width, SteelDiameter, SlabThickness, SteelSpacing)
                    VALUES (@ProjectFloorID, @Length, @Width, @SteelDiameter, @SlabThickness, @SteelSpacing);
                `);
        }

        const elecByRoom = new Map(dElec.map((e) => [e.RoomID, e]));
        const bathByRoom = new Map(dBath.map((b) => [b.RoomID, b]));
        const finByRoom = new Map(dFinishing.map((f) => [f.RoomID, f]));

        for (const dr of dRooms) {
            const pFloorId = floorIdMap.get(dr.FloorID);
            const pRoomId = roomIdMap.get(dr.RoomID);
            if (!pFloorId || !pRoomId) continue;
            const fin = finByRoom.get(dr.RoomID) || {};
            const el = elecByRoom.get(dr.RoomID) || {};
            const bt = bathByRoom.get(dr.RoomID) || {};

            await new sql.Request(transaction)
                .input('ProjectFloorID', sql.Int, pFloorId)
                .input('ProjectRoomID', sql.Int, pRoomId)
                .input('FlooringMaterial', sql.NVarChar(80), fin.FlooringMaterial || null)
                .input('SkirtingMaterial', sql.NVarChar(80), fin.SkirtingMaterial || null)
                .input('WallTileMaterial', sql.NVarChar(80), fin.WallTileMaterial || null)
                .input('WallTileHeight', sql.Decimal(10, 2), fin.WallTileHeight ?? null)
                .input('PlasterRequired', sql.Bit, fin.PlasterRequired != null ? Boolean(fin.PlasterRequired) : true)
                .input('PlasterHeight', sql.Decimal(10, 2), fin.PlasterHeight ?? null)
                .input('CeilingType', sql.NVarChar(100), fin.CeilingType || null)
                .input('WallPaint', sql.NVarChar(50), fin.WallPaint || null)
                .input('DoorMaterial', sql.NVarChar(80), fin.DoorMaterial || null)
                .input('DoorPaint', sql.NVarChar(80), fin.DoorPaint || null)
                .input('WindowMaterial', sql.NVarChar(80), fin.WindowMaterial || null)
                .input('WindowPaint', sql.NVarChar(80), fin.WindowPaint || null)
                .input('WindowGrid', sql.Bit, fin.WindowGrid ?? null)
                .input('GlassType', sql.NVarChar(80), fin.GlassType || null)
                .input('Lights', sql.Int, el.Lights ?? null)
                .input('Fans', sql.Int, el.Fans ?? null)
                .input('Switches', sql.Int, el.Switches ?? null)
                .input('Sockets', sql.Int, el.Sockets ?? null)
                .input('ExhaustFans', sql.Int, el.ExhaustFans ?? null)
                .input('LightType', sql.NVarChar(80), el.LightType || null)
                .input('LightWire', sql.NVarChar(80), el.LightWire || null)
                .input('SocketWire', sql.NVarChar(80), el.SocketWire || null)
                .input('ToiletQuantity', sql.Int, bt.ToiletQuantity ?? null)
                .input('ToiletType', sql.NVarChar(100), bt.ToiletType || null)
                .input('WashBasinQuantity', sql.Int, bt.WashBasinQuantity ?? null)
                .input('WashBasinType', sql.NVarChar(100), bt.WashBasinType || null)
                .input('ShowerQuantity', sql.Int, bt.ShowerQuantity ?? null)
                .input('ShowerType', sql.NVarChar(100), bt.ShowerType || null)
                .input('HandBidetQuantity', sql.Int, bt.HandBidetQuantity ?? null)
                .input('HandBidetType', sql.NVarChar(100), bt.HandBidetType || null)
                .input('BathroomTapsQuantity', sql.Int, bt.BathroomTapsQuantity ?? null)
                .input('BathroomTapsType', sql.NVarChar(100), bt.BathroomTapsType || null)
                .input('KitchenSinkQuantity', sql.Int, bt.KitchenSinkQuantity ?? null)
                .input('KitchenSinkType', sql.NVarChar(100), bt.KitchenSinkType || null)
                .input('KitchenPlatformLength', sql.Decimal(8, 2), bt.KitchenPlatformLength ?? null)
                .input('KitchenPlatformMaterial', sql.NVarChar(80), bt.KitchenPlatformMaterial || null)
                .input('CabinetBaseLength', sql.Decimal(8, 2), bt.CabinetBaseLength ?? null)
                .input('CabinetWallLength', sql.Decimal(8, 2), bt.CabinetWallLength ?? null)
                .input('CabinetMaterial', sql.NVarChar(80), bt.CabinetMaterial || null)
                .input('CabinetFinish', sql.NVarChar(80), bt.CabinetFinish || null)
                .input('KitchenTapsQuantity', sql.Int, bt.KitchenTapsQuantity ?? null)
                .input('KitchenTapsType', sql.NVarChar(100), bt.KitchenTapsType || null)
                .query(`
                    INSERT INTO dbo.ProjectRoomFinishing (
                        ProjectFloorID, ProjectRoomID, FlooringMaterial, SkirtingMaterial,
                        WallTileMaterial, WallTileHeight, PlasterRequired, PlasterHeight,
                        CeilingType, WallPaint, DoorMaterial, DoorPaint,
                        WindowMaterial, WindowPaint, WindowGrid, GlassType,
                        Lights, Fans, Switches, Sockets, ExhaustFans, LightType, LightWire, SocketWire,
                        ToiletQuantity, ToiletType, WashBasinQuantity, WashBasinType,
                        ShowerQuantity, ShowerType, HandBidetQuantity, HandBidetType,
                        BathroomTapsQuantity, BathroomTapsType, KitchenSinkQuantity, KitchenSinkType,
                        KitchenPlatformLength, KitchenPlatformMaterial, CabinetBaseLength, CabinetWallLength,
                        CabinetMaterial, CabinetFinish, KitchenTapsQuantity, KitchenTapsType
                    )
                    VALUES (
                        @ProjectFloorID, @ProjectRoomID, @FlooringMaterial, @SkirtingMaterial,
                        @WallTileMaterial, @WallTileHeight, @PlasterRequired, @PlasterHeight,
                        @CeilingType, @WallPaint, @DoorMaterial, @DoorPaint,
                        @WindowMaterial, @WindowPaint, @WindowGrid, @GlassType,
                        @Lights, @Fans, @Switches, @Sockets, @ExhaustFans, @LightType, @LightWire, @SocketWire,
                        @ToiletQuantity, @ToiletType, @WashBasinQuantity, @WashBasinType,
                        @ShowerQuantity, @ShowerType, @HandBidetQuantity, @HandBidetType,
                        @BathroomTapsQuantity, @BathroomTapsType, @KitchenSinkQuantity, @KitchenSinkType,
                        @KitchenPlatformLength, @KitchenPlatformMaterial, @CabinetBaseLength, @CabinetWallLength,
                        @CabinetMaterial, @CabinetFinish, @KitchenTapsQuantity, @KitchenTapsType
                    );
                `);
        }

        // Seed default Class A selections
        for (const dq of defaultQualities) {
            await new sql.Request(transaction)
                .input('VersionID', sql.Int, versionId)
                .input('MaterialID', sql.Int, dq.MaterialID)
                .input('QualityID', sql.Int, dq.QualityID)
                .query(`
                    INSERT INTO dbo.ProjectMaterialSelections (VersionID, MaterialID, QualityID)
                    VALUES (@VersionID, @MaterialID, @QualityID);
                `);
        }

        await new sql.Request(transaction)
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, versionId)
            .input('ActionType', sql.NVarChar(50), 'Created')
            .input('EntityType', sql.NVarChar(50), 'Project')
            .input('EntityID', sql.Int, projectId)
            .input('ChangeDescription', sql.NVarChar(500), `Project created from design "${design.DesignName}" (${mode})`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, @ActionType, @EntityType, @EntityID, @ChangeDescription);
            `);

        await transaction.commit();
        transaction = null;

        // Generate initial live vendor bill
        let bill = null;
        try {
            bill = await generateOrRefreshProjectBill({
                projectId,
                customerId: customer.CustomerID,
                isRefresh: false,
            });
        } catch (boqErr) {
            console.warn('Initial BOQ generation skipped:', boqErr.message);
        }

        return res.status(201).json({
            success: true,
            message: 'Project created successfully.',
            projectId,
            versionId,
            projectName,
            bill,
        });
    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch {}
        }
        console.error('Create customer project error:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to create project from design.',
        });
    }
};

// ==========================================
// GET /api/customer/projects
// ==========================================
const getCustomerProjects = async (req, res) => {
    try {
        const customer = await getCustomerProfileRow(req.user.userId);
        if (!customer) {
            return res.status(404).json({ success: false, message: 'Customer profile not found.' });
        }

        const pool = await poolPromise;
        const result = await pool.request()
            .input('CustomerID', sql.Int, customer.CustomerID)
            .query(`
                SELECT
                    PR.ProjectID AS projectId,
                    PR.DesignID AS designId,
                    PR.ProjectName AS projectName,
                    PR.ProjectStatus AS projectStatus,
                    PR.CreatedAt AS createdAt,
                    PR.UpdatedAt AS updatedAt,
                    HD.DesignName AS designName,
                    PS.PlotName AS plotName,
                    PS.AreaSqFt AS areaSqFt,
                    PD.Length AS length,
                    PD.Width AS width,
                    ISNULL(F.TotalFloors, 0) AS totalFloors,
                    LatestBOQ.BOQVersionID AS boqVersionId,
                    LatestBOQ.TotalEstimatedCost AS estimatedCost,
                    LatestBOQ.LastRefreshedAt AS lastRefreshedAt,
                    VP.ShopName AS suggestedVendorName,
                    Preview.FileID AS previewFileId
                FROM dbo.CustomerProjects PR
                INNER JOIN dbo.HouseDesigns HD ON HD.DesignID = PR.DesignID
                INNER JOIN dbo.PlotDimensions PD ON PD.DimensionID = HD.DimensionID
                INNER JOIN dbo.PlotSizes PS ON PS.PlotSizeID = PD.PlotSizeID
                OUTER APPLY (
                    SELECT COUNT(*) AS TotalFloors
                    FROM dbo.DesignFloors DF
                    WHERE DF.DesignID = HD.DesignID
                ) F
                OUTER APPLY (
                    SELECT TOP 1 BV.BOQVersionID, BV.TotalEstimatedCost, BV.SuggestedVendorID, BV.LastRefreshedAt
                    FROM dbo.BOQVersions BV
                    WHERE BV.ProjectID = PR.ProjectID
                    ORDER BY BV.BOQNumber DESC, BV.BOQVersionID DESC
                ) LatestBOQ
                LEFT JOIN dbo.VendorProfiles VP ON VP.VendorID = LatestBOQ.SuggestedVendorID
                OUTER APPLY (
                    SELECT TOP 1 DFI.FileID
                    FROM dbo.DesignFiles DFI
                    WHERE DFI.DesignID = HD.DesignID AND DFI.FileType LIKE 'image/%'
                    ORDER BY CASE DFI.FilePurpose WHEN 'FrontElevation' THEN 1 WHEN 'FloorPlan' THEN 2 ELSE 3 END, DFI.FileID DESC
                ) Preview
                WHERE PR.CustomerID = @CustomerID
                ORDER BY PR.UpdatedAt DESC, PR.ProjectID DESC;
            `);

        return res.status(200).json({
            success: true,
            projects: result.recordset || [],
        });
    } catch (error) {
        console.error('Get customer projects error:', error);
        return res.status(500).json({ success: false, message: 'Unable to retrieve projects.' });
    }
};

// ==========================================
// GET /api/customer/projects/:projectId
// ==========================================
const getCustomerProjectDetails = async (req, res) => {
    try {
        const customer = await getCustomerProfileRow(req.user.userId);
        if (!customer) {
            return res.status(404).json({ success: false, message: 'Customer profile not found.' });
        }

        const projectId = Number(req.params.projectId);
        if (!Number.isInteger(projectId) || projectId <= 0) {
            return res.status(400).json({ success: false, message: 'Invalid projectId.' });
        }

        const pool = await poolPromise;
        const projRes = await pool.request()
            .input('ProjectID', sql.Int, projectId)
            .input('CustomerID', sql.Int, customer.CustomerID)
            .query(`
                SELECT TOP 1
                    PR.ProjectID AS projectId,
                    PR.DesignID AS designId,
                    PR.ProjectName AS projectName,
                    PR.ProjectStatus AS projectStatus,
                    PR.CreatedAt AS createdAt,
                    PR.UpdatedAt AS updatedAt,
                    HD.DesignName AS designName,
                    HD.Description AS designDescription,
                    PS.PlotName AS plotName,
                    PS.AreaSqFt AS areaSqFt,
                    PD.Length AS length,
                    PD.Width AS width,
                    DV.VersionID AS versionId,
                    DV.VersionNumber AS versionNumber,
                    DV.VersionDescription AS versionDescription
                FROM dbo.CustomerProjects PR
                INNER JOIN dbo.HouseDesigns HD ON HD.DesignID = PR.DesignID
                INNER JOIN dbo.PlotDimensions PD ON PD.DimensionID = HD.DimensionID
                INNER JOIN dbo.PlotSizes PS ON PS.PlotSizeID = PD.PlotSizeID
                INNER JOIN dbo.DesignVersions DV ON DV.ProjectID = PR.ProjectID
                WHERE PR.ProjectID = @ProjectID AND PR.CustomerID = @CustomerID
                ORDER BY DV.VersionNumber DESC, DV.VersionID DESC;
            `);

        const project = projRes.recordset[0];
        if (!project) {
            return res.status(404).json({ success: false, message: 'Project not found.' });
        }

        const detailsRes = await pool.request()
            .input('VersionID', sql.Int, project.versionId)
            .input('ProjectID', sql.Int, projectId)
            .input('DesignID', sql.Int, project.designId)
            .query(`
                SELECT ProjectFloorID AS projectFloorId, OriginalFloorID AS originalFloorId, FloorName AS floorName, FloorNumber AS floorNumber, WallHeight AS wallHeight, NormalWallThickness AS normalWallThickness
                FROM dbo.ProjectFloors WHERE VersionID = @VersionID ORDER BY FloorNumber;

                SELECT PR.ProjectRoomID AS projectRoomId, PR.ProjectFloorID AS projectFloorId, PF.FloorNumber AS floorNumber, PR.RoomName AS roomName, PR.RoomType AS roomType, PR.Length AS length, PR.Width AS width, PR.IsActive AS isActive
                FROM dbo.ProjectRooms PR INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PR.ProjectFloorID
                WHERE PF.VersionID = @VersionID AND PR.IsActive = 1 ORDER BY PF.FloorNumber, PR.ProjectRoomID;

                SELECT PW.ProjectWallID AS projectWallId, PW.ProjectFloorID AS projectFloorId, PF.FloorNumber AS floorNumber, PW.WallName AS wallName, PW.Length AS length, PW.Height AS height, PW.Thickness AS thickness, PW.SharedThickness AS sharedThickness
                FROM dbo.ProjectWalls PW INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PW.ProjectFloorID
                WHERE PF.VersionID = @VersionID AND PW.IsActive = 1 ORDER BY PF.FloorNumber, PW.ProjectWallID;

                SELECT PO.ProjectOpeningID AS projectOpeningId, PO.ProjectWallID AS projectWallId, PO.OpeningType AS openingType, PO.OpeningName AS openingName, PO.Width AS width, PO.Height AS height, PO.Position AS position
                FROM dbo.ProjectOpenings PO INNER JOIN dbo.ProjectWalls PW ON PW.ProjectWallID = PO.ProjectWallID INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PW.ProjectFloorID
                WHERE PF.VersionID = @VersionID AND PO.IsActive = 1;

                SELECT PRS.ProjectRoofSlabID AS projectRoofSlabId, PRS.ProjectFloorID AS projectFloorId, PF.FloorNumber AS floorNumber, PRS.Length AS length, PRS.Width AS width, PRS.SteelDiameter AS steelDiameter, PRS.SlabThickness AS slabThickness, PRS.SteelSpacing AS steelSpacing
                FROM dbo.ProjectRoofSlabs PRS INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PRS.ProjectFloorID
                WHERE PF.VersionID = @VersionID ORDER BY PF.FloorNumber;

                SELECT PRF.*, PF.FloorNumber AS floorNumber, PR.RoomName AS roomName, PR.RoomType AS roomType, PR.Length AS roomLength, PR.Width AS roomWidth
                FROM dbo.ProjectRoomFinishing PRF
                INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PRF.ProjectFloorID
                INNER JOIN dbo.ProjectRooms PR ON PR.ProjectRoomID = PRF.ProjectRoomID
                WHERE PF.VersionID = @VersionID AND PR.IsActive = 1
                ORDER BY PF.FloorNumber, PR.ProjectRoomID;

                SELECT PMS.SelectionID AS selectionId, PMS.MaterialID AS materialId, M.MaterialName AS materialName, MC.CategoryName AS categoryName, PMS.QualityID AS qualityId, MQ.QualityName AS qualityName
                FROM dbo.ProjectMaterialSelections PMS
                INNER JOIN dbo.Materials M ON M.MaterialID = PMS.MaterialID
                INNER JOIN dbo.MaterialCategories MC ON MC.CategoryID = M.CategoryID
                INNER JOIN dbo.MaterialQualities MQ ON MQ.QualityID = PMS.QualityID
                WHERE PMS.VersionID = @VersionID;

                SELECT RM.MergeID AS mergeId, RM.FirstRoomID AS firstRoomId, RM.SecondRoomID AS secondRoomId, RM.SharedWallID AS sharedWallId, RM.CreatedAt AS createdAt
                FROM dbo.RoomMerges RM WHERE RM.VersionID = @VersionID AND RM.IsActive = 1;

                SELECT TOP 20 HistoryID AS historyId, ActionType AS actionType, EntityType AS entityType, ChangeDescription AS changeDescription, CreatedAt AS createdAt
                FROM dbo.CustomizationHistory WHERE ProjectID = @ProjectID ORDER BY CreatedAt DESC, HistoryID DESC;

                SELECT FileID AS fileId, FileName AS fileName, FileType AS fileType, FilePurpose AS filePurpose, FloorNumber AS floorNumber
                FROM dbo.DesignFiles WHERE DesignID = @DesignID ORDER BY FileID ASC;

                SELECT PRW.ProjectRoomID AS projectRoomId, PRW.ProjectWallID AS projectWallId, PRW.WallCode AS wallCode, PRW.SharedLength AS sharedLength, PRW.IsOpen AS isOpen, PF.FloorNumber AS floorNumber
                FROM dbo.ProjectRoomWalls PRW
                INNER JOIN dbo.ProjectRooms PR ON PR.ProjectRoomID = PRW.ProjectRoomID
                INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PR.ProjectFloorID
                WHERE PF.VersionID = @VersionID AND PR.IsActive = 1;

                SELECT
                    C.ConnectionID AS connectionId,
                    C.Room1ID AS room1Id, C.Wall1ID AS wall1Id, C.Room1SharedLength AS room1SharedLength, C.Room1IsOpen AS room1IsOpen,
                    C.Room2ID AS room2Id, C.Wall2ID AS wall2Id, C.Room2SharedLength AS room2SharedLength, C.Room2IsOpen AS room2IsOpen,
                    R1.RoomName AS room1Name, R2.RoomName AS room2Name,
                    W1.WallName AS wall1Name, W2.WallName AS wall2Name,
                    PF1.FloorNumber AS floorNumber
                FROM dbo.ProjectSharedWallConnections C
                INNER JOIN dbo.ProjectRooms R1 ON R1.ProjectRoomID = C.Room1ID
                INNER JOIN dbo.ProjectRooms R2 ON R2.ProjectRoomID = C.Room2ID
                INNER JOIN dbo.ProjectWalls W1 ON W1.ProjectWallID = C.Wall1ID
                INNER JOIN dbo.ProjectWalls W2 ON W2.ProjectWallID = C.Wall2ID
                INNER JOIN dbo.ProjectFloors PF1 ON PF1.ProjectFloorID = R1.ProjectFloorID
                WHERE C.VersionID = @VersionID AND R1.IsActive = 1 AND R2.IsActive = 1;
            `);

        return res.status(200).json({
            success: true,
            project,
            floors: detailsRes.recordsets[0] || [],
            rooms: detailsRes.recordsets[1] || [],
            walls: detailsRes.recordsets[2] || [],
            openings: detailsRes.recordsets[3] || [],
            roofSlabs: detailsRes.recordsets[4] || [],
            roomFinishing: detailsRes.recordsets[5] || [],
            materialSelections: detailsRes.recordsets[6] || [],
            roomMerges: detailsRes.recordsets[7] || [],
            customizationHistory: detailsRes.recordsets[8] || [],
            files: detailsRes.recordsets[9] || [],
            roomWalls: detailsRes.recordsets[10] || [],
            sharedWallConnections: detailsRes.recordsets[11] || [],
        });
    } catch (error) {
        console.error('Get customer project details error:', error);
        return res.status(500).json({ success: false, message: 'Unable to load project details.' });
    }
};

// ==========================================
// HELPER: VERIFY PROJECT OWNERSHIP + VERSION
// ==========================================
async function getOwnedProjectVersion(pool, userId, projectId) {
    const res = await pool.request()
        .input('UserID', sql.Int, userId)
        .input('ProjectID', sql.Int, projectId)
        .query(`
            SELECT TOP 1
                CP.CustomerID,
                PR.ProjectID,
                PR.DesignID,
                DV.VersionID
            FROM dbo.CustomerProjects PR
            INNER JOIN dbo.CustomerProfiles CP ON CP.CustomerID = PR.CustomerID
            INNER JOIN dbo.DesignVersions DV ON DV.ProjectID = PR.ProjectID
            WHERE CP.UserID = @UserID AND PR.ProjectID = @ProjectID
            ORDER BY DV.VersionNumber DESC, DV.VersionID DESC;
        `);
    return res.recordset[0] || null;
}

// ==========================================
// CUSTOMIZATION: ADD / UPDATE ROOM, MERGE ROOMS
// ==========================================
const addProjectRoom = async (req, res) => {
    let transaction;
    try {
        const projectId = Number(req.params.projectId);
        const { floorNumber = 0, roomName, roomType = 'Bedroom', length, width } = req.body || {};

        if (!roomName || !(Number(length) > 0) || !(Number(width) > 0)) {
            return res.status(400).json({ success: false, message: 'Room name, positive length, and positive width are required.' });
        }

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        const fRes = await pool.request()
            .input('VersionID', sql.Int, owned.VersionID)
            .input('FloorNumber', sql.Int, Number(floorNumber))
            .query(`SELECT TOP 1 * FROM dbo.ProjectFloors WHERE VersionID = @VersionID AND FloorNumber = @FloorNumber;`);

        const floor = fRes.recordset[0];
        if (!floor) return res.status(404).json({ success: false, message: 'Floor not found in project.' });

        transaction = new sql.Transaction(pool);
        await transaction.begin();

        const rIns = await new sql.Request(transaction)
            .input('ProjectFloorID', sql.Int, floor.ProjectFloorID)
            .input('RoomName', sql.NVarChar(100), String(roomName).trim())
            .input('RoomType', sql.NVarChar(50), String(roomType).trim())
            .input('Length', sql.Decimal(8, 2), Number(length))
            .input('Width', sql.Decimal(8, 2), Number(width))
            .query(`
                INSERT INTO dbo.ProjectRooms (ProjectFloorID, RoomName, RoomType, Length, Width, IsActive)
                OUTPUT INSERTED.ProjectRoomID
                VALUES (@ProjectFloorID, @RoomName, @RoomType, @Length, @Width, 1);
            `);
        const newRoomId = rIns.recordset[0].ProjectRoomID;

        const wallH = Number(floor.WallHeight || 10);
        const wallT = Number(floor.NormalWallThickness || 9);
        const wallLengths = [Number(length), Number(width), Number(length), Number(width)];

        for (let i = 0; i < wallLengths.length; i++) {
            const wIns = await new sql.Request(transaction)
                .input('ProjectFloorID', sql.Int, floor.ProjectFloorID)
                .input('WallName', sql.NVarChar(100), `${String(roomName).trim()} W${i + 1}`)
                .input('Length', sql.Decimal(8, 2), wallLengths[i])
                .input('Height', sql.Decimal(8, 2), wallH)
                .input('Thickness', sql.Decimal(5, 2), wallT)
                .query(`
                    INSERT INTO dbo.ProjectWalls (ProjectFloorID, WallName, Length, Height, Thickness, IsActive)
                    OUTPUT INSERTED.ProjectWallID
                    VALUES (@ProjectFloorID, @WallName, @Length, @Height, @Thickness, 1);
                `);

            await new sql.Request(transaction)
                .input('ProjectRoomID', sql.Int, newRoomId)
                .input('ProjectWallID', sql.Int, wIns.recordset[0].ProjectWallID)
                .query(`INSERT INTO dbo.ProjectRoomWalls (ProjectRoomID, ProjectWallID) VALUES (@ProjectRoomID, @ProjectWallID);`);
        }

        await new sql.Request(transaction)
            .input('ProjectFloorID', sql.Int, floor.ProjectFloorID)
            .input('ProjectRoomID', sql.Int, newRoomId)
            .query(`
                INSERT INTO dbo.ProjectRoomFinishing (ProjectFloorID, ProjectRoomID, FlooringMaterial, WallPaint, CeilingType, PlasterRequired, Lights, Fans, Switches, Sockets)
                VALUES (@ProjectFloorID, @ProjectRoomID, 'Tile 2'' x 2''', 'Emulsion', 'Plaster & fall ceiling', 1, 2, 1, 4, 2);
            `);

        await new sql.Request(transaction)
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, newRoomId)
            .input('ChangeDescription', sql.NVarChar(500), `Added ${roomName} (${length}x${width} ft) on floor ${floorNumber}`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'AddRoom', 'Room', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        await transaction.commit();
        transaction = null;

        return res.status(201).json({ success: true, message: 'Room added successfully.', projectRoomId: newRoomId });
    } catch (error) {
        if (transaction) try { await transaction.rollback(); } catch {}
        console.error('Add project room error:', error);
        return res.status(500).json({ success: false, message: 'Unable to add room.' });
    }
};

const updateProjectRoom = async (req, res) => {
    try {
        const projectId = Number(req.params.projectId);
        const projectRoomId = Number(req.params.projectRoomId);
        const { roomName, roomType, length, width, isActive } = req.body || {};

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        const rRes = await pool.request()
            .input('ProjectRoomID', sql.Int, projectRoomId)
            .input('VersionID', sql.Int, owned.VersionID)
            .query(`
                SELECT PR.*
                FROM dbo.ProjectRooms PR
                INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PR.ProjectFloorID
                WHERE PR.ProjectRoomID = @ProjectRoomID AND PF.VersionID = @VersionID;
            `);
        const current = rRes.recordset[0];
        if (!current) return res.status(404).json({ success: false, message: 'Room not found in project.' });

        const nextLen = length !== undefined ? Number(length) : Number(current.Length);
        const nextWid = width !== undefined ? Number(width) : Number(current.Width);
        const nextActive = isActive !== undefined ? Boolean(isActive) : Boolean(current.IsActive);

        if (!(nextLen > 0) || !(nextWid > 0)) {
            return res.status(400).json({ success: false, message: 'Room dimensions must be positive.' });
        }

        await pool.request()
            .input('ProjectRoomID', sql.Int, projectRoomId)
            .input('RoomName', sql.NVarChar(100), String(roomName || current.RoomName).trim())
            .input('RoomType', sql.NVarChar(50), String(roomType || current.RoomType).trim())
            .input('Length', sql.Decimal(8, 2), nextLen)
            .input('Width', sql.Decimal(8, 2), nextWid)
            .input('IsActive', sql.Bit, nextActive)
            .query(`
                UPDATE dbo.ProjectRooms
                SET RoomName = @RoomName, RoomType = @RoomType, Length = @Length, Width = @Width, IsActive = @IsActive
                WHERE ProjectRoomID = @ProjectRoomID;
            `);

        // Scale linked walls proportionally if room size changed or deactivate if room removed
        if (!nextActive) {
            await pool.request()
                .input('ProjectRoomID', sql.Int, projectRoomId)
                .query(`
                    UPDATE PW SET PW.IsActive = 0
                    FROM dbo.ProjectWalls PW
                    INNER JOIN dbo.ProjectRoomWalls PRW ON PRW.ProjectWallID = PW.ProjectWallID
                    WHERE PRW.ProjectRoomID = @ProjectRoomID;
                `);
        } else if (nextLen !== Number(current.Length) || nextWid !== Number(current.Width)) {
            const oldPerim = 2 * (Number(current.Length) + Number(current.Width));
            const newPerim = 2 * (nextLen + nextWid);
            const scale = oldPerim > 0 ? newPerim / oldPerim : 1;
            await pool.request()
                .input('ProjectRoomID', sql.Int, projectRoomId)
                .input('Scale', sql.Decimal(10, 4), scale)
                .query(`
                    UPDATE PW SET PW.Length = ROUND(PW.Length * @Scale, 2)
                    FROM dbo.ProjectWalls PW
                    INNER JOIN dbo.ProjectRoomWalls PRW ON PRW.ProjectWallID = PW.ProjectWallID
                    WHERE PRW.ProjectRoomID = @ProjectRoomID AND PW.IsActive = 1;
                `);
        }

        await pool.request()
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, projectRoomId)
            .input('ChangeDescription', sql.NVarChar(500), nextActive ? `Updated room ${roomName || current.RoomName} (${nextLen}x${nextWid} ft)` : `Removed room ${current.RoomName}`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'UpdateRoom', 'Room', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        return res.status(200).json({ success: true, message: 'Room updated successfully.' });
    } catch (error) {
        console.error('Update project room error:', error);
        return res.status(500).json({ success: false, message: 'Unable to update room.' });
    }
};

const mergeProjectRooms = async (req, res) => {
    let transaction;
    try {
        const projectId = Number(req.params.projectId);
        const { firstRoomId, secondRoomId, mergedRoomName } = req.body || {};

        if (!firstRoomId || !secondRoomId || Number(firstRoomId) === Number(secondRoomId)) {
            return res.status(400).json({ success: false, message: 'Two distinct rooms are required to merge.' });
        }

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        const roomsRes = await pool.request()
            .input('R1', sql.Int, Number(firstRoomId))
            .input('R2', sql.Int, Number(secondRoomId))
            .input('VersionID', sql.Int, owned.VersionID)
            .query(`
                SELECT PR.*
                FROM dbo.ProjectRooms PR
                INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PR.ProjectFloorID
                WHERE PR.ProjectRoomID IN (@R1, @R2) AND PF.VersionID = @VersionID AND PR.IsActive = 1;
            `);

        if (roomsRes.recordset.length !== 2) {
            return res.status(404).json({ success: false, message: 'Selected rooms not found.' });
        }

        const r1 = roomsRes.recordset.find((r) => r.ProjectRoomID === Number(firstRoomId));
        const r2 = roomsRes.recordset.find((r) => r.ProjectRoomID === Number(secondRoomId));
        if (r1.ProjectFloorID !== r2.ProjectFloorID) {
            return res.status(400).json({ success: false, message: 'Rooms must be on the same floor to merge.' });
        }

        // Find shared wall or pick one wall of secondRoom as separating wall
        const sharedRes = await pool.request()
            .input('R1', sql.Int, r1.ProjectRoomID)
            .input('R2', sql.Int, r2.ProjectRoomID)
            .query(`
                SELECT TOP 1 PRW1.ProjectWallID
                FROM dbo.ProjectRoomWalls PRW1
                INNER JOIN dbo.ProjectRoomWalls PRW2 ON PRW1.ProjectWallID = PRW2.ProjectWallID
                WHERE PRW1.ProjectRoomID = @R1 AND PRW2.ProjectRoomID = @R2;

                SELECT TOP 1 ProjectWallID FROM dbo.ProjectRoomWalls WHERE ProjectRoomID = @R2;
            `);

        const sharedWallId =
            sharedRes.recordsets[0][0]?.ProjectWallID || sharedRes.recordsets[1][0]?.ProjectWallID;

        if (!sharedWallId) {
            return res.status(400).json({ success: false, message: 'No wall found to connect rooms.' });
        }

        transaction = new sql.Transaction(pool);
        await transaction.begin();

        await new sql.Request(transaction)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('R1', sql.Int, r1.ProjectRoomID)
            .input('R2', sql.Int, r2.ProjectRoomID)
            .input('SharedWallID', sql.Int, sharedWallId)
            .query(`
                INSERT INTO dbo.RoomMerges (VersionID, FirstRoomID, SecondRoomID, SharedWallID, IsActive)
                VALUES (@VersionID, @R1, @R2, @SharedWallID, 1);
            `);

        // Deactivate shared wall so brick/plaster BOQ decreases accurately
        await new sql.Request(transaction)
            .input('WallID', sql.Int, sharedWallId)
            .query(`UPDATE dbo.ProjectWalls SET IsActive = 0 WHERE ProjectWallID = @WallID;`);

        const combinedLength = Number(r1.Length) + Number(r2.Length);
        const combinedWidth = Math.max(Number(r1.Width), Number(r2.Width));
        const newName = String(mergedRoomName || `${r1.RoomName} + ${r2.RoomName}`).slice(0, 100);

        await new sql.Request(transaction)
            .input('R1', sql.Int, r1.ProjectRoomID)
            .input('R2', sql.Int, r2.ProjectRoomID)
            .input('RoomName', sql.NVarChar(100), newName)
            .input('Length', sql.Decimal(8, 2), combinedLength)
            .input('Width', sql.Decimal(8, 2), combinedWidth)
            .query(`
                UPDATE dbo.ProjectRooms SET RoomName = @RoomName, Length = @Length, Width = @Width WHERE ProjectRoomID = @R1;
                UPDATE dbo.ProjectRooms SET IsActive = 0 WHERE ProjectRoomID = @R2;
            `);

        await new sql.Request(transaction)
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, r1.ProjectRoomID)
            .input('ChangeDescription', sql.NVarChar(500), `Merged "${r1.RoomName}" and "${r2.RoomName}" into "${newName}"`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'MergeRooms', 'Room', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        await transaction.commit();
        transaction = null;

        return res.status(200).json({ success: true, message: 'Rooms merged successfully.' });
    } catch (error) {
        if (transaction) try { await transaction.rollback(); } catch {}
        console.error('Merge project rooms error:', error);
        return res.status(500).json({ success: false, message: 'Unable to merge rooms.' });
    }
};

// ==========================================
// CUSTOMIZATION: WALLS, OPENINGS, SHARED WALLS
// ==========================================
const updateProjectWall = async (req, res) => {
    try {
        const projectId = Number(req.params.projectId);
        const projectWallId = Number(req.params.projectWallId);
        const { length, thickness, sharedThickness } = req.body || {};

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        const wRes = await pool.request()
            .input('ProjectWallID', sql.Int, projectWallId)
            .input('VersionID', sql.Int, owned.VersionID)
            .query(`
                SELECT PW.*
                FROM dbo.ProjectWalls PW
                INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PW.ProjectFloorID
                WHERE PW.ProjectWallID = @ProjectWallID AND PF.VersionID = @VersionID;
            `);

        const wall = wRes.recordset[0];
        if (!wall) return res.status(404).json({ success: false, message: 'Wall not found in project.' });

        const nextLen = length !== undefined ? Number(length) : Number(wall.Length);
        const nextThk = thickness !== undefined ? Number(thickness) : Number(wall.Thickness);
        const nextSharedThk =
            sharedThickness !== undefined
                ? sharedThickness === null || sharedThickness === ''
                    ? null
                    : Number(sharedThickness)
                : wall.SharedThickness;

        if (!(nextLen > 0) || !(nextThk > 0)) {
            return res.status(400).json({ success: false, message: 'Wall length and thickness must be positive.' });
        }

        await pool.request()
            .input('ProjectWallID', sql.Int, projectWallId)
            .input('Length', sql.Decimal(8, 2), nextLen)
            .input('Thickness', sql.Decimal(5, 2), nextSharedThk || nextThk)
            .input('SharedThickness', sql.Decimal(5, 2), nextSharedThk)
            .query(`
                UPDATE dbo.ProjectWalls
                SET Length = @Length, Thickness = @Thickness, SharedThickness = @SharedThickness
                WHERE ProjectWallID = @ProjectWallID;
            `);

        await pool.request()
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, projectWallId)
            .input('ChangeDescription', sql.NVarChar(500), `Updated wall ${wall.WallName || projectWallId} (${nextLen} ft, ${nextSharedThk || nextThk}" thick)`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'UpdateWall', 'Wall', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        return res.status(200).json({ success: true, message: 'Wall updated successfully.' });
    } catch (error) {
        console.error('Update project wall error:', error);
        return res.status(500).json({ success: false, message: 'Unable to update wall.' });
    }
};

const addProjectOpening = async (req, res) => {
    try {
        const projectId = Number(req.params.projectId);
        const projectWallId = Number(req.params.projectWallId);
        const { openingType, openingName, width, height, position = 0 } = req.body || {};

        if (!['Door', 'Window'].includes(openingType) || !(Number(width) > 0) || !(Number(height) > 0)) {
            return res.status(400).json({ success: false, message: 'Valid openingType (Door/Window), width, and height are required.' });
        }

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        const wCheck = await pool.request()
            .input('ProjectWallID', sql.Int, projectWallId)
            .input('VersionID', sql.Int, owned.VersionID)
            .query(`
                SELECT PW.ProjectWallID
                FROM dbo.ProjectWalls PW
                INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PW.ProjectFloorID
                WHERE PW.ProjectWallID = @ProjectWallID AND PF.VersionID = @VersionID;
            `);
        if (!wCheck.recordset.length) return res.status(404).json({ success: false, message: 'Wall not found.' });

        const ins = await pool.request()
            .input('ProjectWallID', sql.Int, projectWallId)
            .input('OpeningType', sql.NVarChar(30), openingType)
            .input('OpeningName', sql.NVarChar(100), openingName || `${openingType} ${width}x${height}`)
            .input('Width', sql.Decimal(8, 2), Number(width))
            .input('Height', sql.Decimal(8, 2), Number(height))
            .input('Position', sql.Decimal(8, 2), Math.max(0, Number(position) || 0))
            .query(`
                INSERT INTO dbo.ProjectOpenings (ProjectWallID, OpeningType, OpeningName, Width, Height, Position, IsActive)
                OUTPUT INSERTED.ProjectOpeningID
                VALUES (@ProjectWallID, @OpeningType, @OpeningName, @Width, @Height, @Position, 1);
            `);

        const openingId = ins.recordset[0].ProjectOpeningID;

        await pool.request()
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, openingId)
            .input('ChangeDescription', sql.NVarChar(500), `Added ${openingType} (${width}' x ${height}')`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'AddOpening', 'Opening', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        return res.status(201).json({ success: true, message: `${openingType} added.`, projectOpeningId: openingId });
    } catch (error) {
        console.error('Add project opening error:', error);
        return res.status(500).json({ success: false, message: 'Unable to add opening.' });
    }
};

const updateProjectOpening = async (req, res) => {
    try {
        const projectId = Number(req.params.projectId);
        const projectOpeningId = Number(req.params.projectOpeningId);
        const { width, height, openingName } = req.body || {};

        if (!(Number(width) > 0) || !(Number(height) > 0)) {
            return res.status(400).json({ success: false, message: 'Positive width and height are required.' });
        }

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        const opRes = await pool.request()
            .input('ProjectOpeningID', sql.Int, projectOpeningId)
            .input('VersionID', sql.Int, owned.VersionID)
            .query(`
                SELECT PO.*
                FROM dbo.ProjectOpenings PO
                INNER JOIN dbo.ProjectWalls PW ON PW.ProjectWallID = PO.ProjectWallID
                INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PW.ProjectFloorID
                WHERE PO.ProjectOpeningID = @ProjectOpeningID AND PF.VersionID = @VersionID;
            `);
        const cur = opRes.recordset[0];
        if (!cur) return res.status(404).json({ success: false, message: 'Opening not found.' });

        await pool.request()
            .input('ProjectOpeningID', sql.Int, projectOpeningId)
            .input('Width', sql.Decimal(8, 2), Number(width))
            .input('Height', sql.Decimal(8, 2), Number(height))
            .input('OpeningName', sql.NVarChar(100), openingName || `${cur.OpeningType} ${width}x${height}`)
            .query(`
                UPDATE dbo.ProjectOpenings
                SET Width = @Width, Height = @Height, OpeningName = @OpeningName
                WHERE ProjectOpeningID = @ProjectOpeningID;
            `);

        await pool.request()
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, projectOpeningId)
            .input('ChangeDescription', sql.NVarChar(500), `Resized ${cur.OpeningType} to ${width}' x ${height}'`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'UpdateOpening', 'Opening', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        return res.status(200).json({ success: true, message: `${cur.OpeningType} updated.` });
    } catch (error) {
        console.error('Update project opening error:', error);
        return res.status(500).json({ success: false, message: 'Unable to update opening.' });
    }
};

const deleteProjectOpening = async (req, res) => {
    try {
        const projectId = Number(req.params.projectId);
        const projectOpeningId = Number(req.params.projectOpeningId);

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        const opRes = await pool.request()
            .input('ProjectOpeningID', sql.Int, projectOpeningId)
            .input('VersionID', sql.Int, owned.VersionID)
            .query(`
                SELECT PO.*
                FROM dbo.ProjectOpenings PO
                INNER JOIN dbo.ProjectWalls PW ON PW.ProjectWallID = PO.ProjectWallID
                INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PW.ProjectFloorID
                WHERE PO.ProjectOpeningID = @ProjectOpeningID AND PF.VersionID = @VersionID;
            `);
        const cur = opRes.recordset[0];
        if (!cur) return res.status(404).json({ success: false, message: 'Opening not found.' });

        await pool.request()
            .input('ProjectOpeningID', sql.Int, projectOpeningId)
            .query(`UPDATE dbo.ProjectOpenings SET IsActive = 0 WHERE ProjectOpeningID = @ProjectOpeningID;`);

        await pool.request()
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, projectOpeningId)
            .input('ChangeDescription', sql.NVarChar(500), `Removed ${cur.OpeningType} (${cur.Width}' x ${cur.Height}')`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'RemoveOpening', 'Opening', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        return res.status(200).json({ success: true, message: `${cur.OpeningType} removed.` });
    } catch (error) {
        console.error('Delete project opening error:', error);
        return res.status(500).json({ success: false, message: 'Unable to remove opening.' });
    }
};

const saveProjectSharedWall = async (req, res) => {
    try {
        const projectId = Number(req.params.projectId);
        const {
            connectionId,
            room1Id,
            wall1Id,
            room2Id,
            wall2Id,
            sharedLength,
            isOpen,
            sharedThickness,
        } = req.body || {};

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        if (connectionId) {
            const cRes = await pool.request()
                .input('ConnectionID', sql.Int, Number(connectionId))
                .input('VersionID', sql.Int, owned.VersionID)
                .query(`SELECT * FROM dbo.ProjectSharedWallConnections WHERE ConnectionID = @ConnectionID AND VersionID = @VersionID;`);
            const conn = cRes.recordset[0];
            if (!conn) return res.status(404).json({ success: false, message: 'Shared wall connection not found.' });

            const nextOpen = isOpen !== undefined ? Boolean(isOpen) : Boolean(conn.Room1IsOpen);
            const nextLen = sharedLength !== undefined && sharedLength !== '' && sharedLength !== null ? Number(sharedLength) : conn.Room1SharedLength;

            await pool.request()
                .input('ConnectionID', sql.Int, conn.ConnectionID)
                .input('IsOpen', sql.Bit, nextOpen)
                .input('SharedLength', sql.Decimal(8, 2), nextLen)
                .query(`
                    UPDATE dbo.ProjectSharedWallConnections
                    SET Room1IsOpen = @IsOpen, Room2IsOpen = @IsOpen,
                        Room1SharedLength = @SharedLength, Room2SharedLength = @SharedLength
                    WHERE ConnectionID = @ConnectionID;
                `);

            if (sharedThickness === 9 || sharedThickness === 4.5 || sharedThickness === '9' || sharedThickness === '4.5') {
                const thk = Number(sharedThickness);
                await pool.request()
                    .input('W1', sql.Int, conn.Wall1ID)
                    .input('W2', sql.Int, conn.Wall2ID)
                    .input('Thk', sql.Decimal(5, 2), thk)
                    .query(`
                        UPDATE dbo.ProjectWalls
                        SET Thickness = @Thk, SharedThickness = @Thk
                        WHERE ProjectWallID IN (@W1, @W2);
                    `);
            }

            await pool.request()
                .input('ProjectID', sql.Int, projectId)
                .input('VersionID', sql.Int, owned.VersionID)
                .input('EntityID', sql.Int, conn.ConnectionID)
                .input('ChangeDescription', sql.NVarChar(500), `${nextOpen ? 'Opened' : 'Closed'} shared wall${sharedThickness ? ` (${sharedThickness}")` : ''}`)
                .query(`
                    INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                    VALUES (@ProjectID, @VersionID, 'UpdateSharedWall', 'SharedWall', @EntityID, @ChangeDescription);
                    UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
                `);

            return res.status(200).json({ success: true, message: 'Shared wall updated successfully.', connectionId: conn.ConnectionID });
        }

        // Create or update connection by (room1Id, wall1Id, room2Id, wall2Id) or toggle a single wall's ProjectRoomWalls.IsOpen
        if (room1Id && wall1Id && room2Id && wall2Id) {
            const r1 = Math.min(Number(room1Id), Number(room2Id));
            const r2 = Math.max(Number(room1Id), Number(room2Id));
            const w1 = r1 === Number(room1Id) ? Number(wall1Id) : Number(wall2Id);
            const w2 = r1 === Number(room1Id) ? Number(wall2Id) : Number(wall1Id);
            const nextOpen = Boolean(isOpen);
            const nextLen = sharedLength != null && sharedLength !== '' ? Number(sharedLength) : null;

            const existing = await pool.request()
                .input('VersionID', sql.Int, owned.VersionID)
                .input('R1', sql.Int, r1)
                .input('W1', sql.Int, w1)
                .input('R2', sql.Int, r2)
                .input('W2', sql.Int, w2)
                .query(`
                    SELECT ConnectionID FROM dbo.ProjectSharedWallConnections
                    WHERE VersionID = @VersionID AND Room1ID = @R1 AND Wall1ID = @W1 AND Room2ID = @R2 AND Wall2ID = @W2;
                `);

            let connId;
            if (existing.recordset.length > 0) {
                connId = existing.recordset[0].ConnectionID;
                await pool.request()
                    .input('ConnectionID', sql.Int, connId)
                    .input('IsOpen', sql.Bit, nextOpen)
                    .input('SharedLength', sql.Decimal(8, 2), nextLen)
                    .query(`
                        UPDATE dbo.ProjectSharedWallConnections
                        SET Room1IsOpen = @IsOpen, Room2IsOpen = @IsOpen,
                            Room1SharedLength = @SharedLength, Room2SharedLength = @SharedLength
                        WHERE ConnectionID = @ConnectionID;
                    `);
            } else {
                const ins = await pool.request()
                    .input('VersionID', sql.Int, owned.VersionID)
                    .input('R1', sql.Int, r1)
                    .input('W1', sql.Int, w1)
                    .input('R2', sql.Int, r2)
                    .input('W2', sql.Int, w2)
                    .input('IsOpen', sql.Bit, nextOpen)
                    .input('SharedLength', sql.Decimal(8, 2), nextLen)
                    .query(`
                        INSERT INTO dbo.ProjectSharedWallConnections (
                            VersionID, Room1ID, Wall1ID, Room2ID, Wall2ID,
                            Room1SharedLength, Room1IsOpen, Room2SharedLength, Room2IsOpen
                        )
                        OUTPUT INSERTED.ConnectionID
                        VALUES (@VersionID, @R1, @W1, @R2, @W2, @SharedLength, @IsOpen, @SharedLength, @IsOpen);
                    `);
                connId = ins.recordset[0].ConnectionID;
            }

            if (sharedThickness === 9 || sharedThickness === 4.5 || sharedThickness === '9' || sharedThickness === '4.5') {
                const thk = Number(sharedThickness);
                await pool.request()
                    .input('W1', sql.Int, w1)
                    .input('W2', sql.Int, w2)
                    .input('Thk', sql.Decimal(5, 2), thk)
                    .query(`UPDATE dbo.ProjectWalls SET Thickness = @Thk, SharedThickness = @Thk WHERE ProjectWallID IN (@W1, @W2);`);
            }

            return res.status(200).json({ success: true, message: 'Shared wall connection saved.', connectionId: connId });
        }

        if (wall1Id) {
            const nextOpen = Boolean(isOpen);
            await pool.request()
                .input('WallID', sql.Int, Number(wall1Id))
                .input('IsOpen', sql.Bit, nextOpen)
                .input('SharedLength', sql.Decimal(8, 2), sharedLength != null && sharedLength !== '' ? Number(sharedLength) : null)
                .query(`
                    UPDATE dbo.ProjectRoomWalls
                    SET IsOpen = @IsOpen, SharedLength = @SharedLength
                    WHERE ProjectWallID = @WallID;
                `);
            if (sharedThickness === 9 || sharedThickness === 4.5 || sharedThickness === '9' || sharedThickness === '4.5') {
                const thk = Number(sharedThickness);
                await pool.request()
                    .input('WallID', sql.Int, Number(wall1Id))
                    .input('Thk', sql.Decimal(5, 2), thk)
                    .query(`UPDATE dbo.ProjectWalls SET Thickness = @Thk, SharedThickness = @Thk WHERE ProjectWallID = @WallID;`);
            }
            return res.status(200).json({ success: true, message: 'Wall open/thickness updated.' });
        }

        return res.status(400).json({ success: false, message: 'Shared wall connection or wall1Id is required.' });
    } catch (error) {
        console.error('Save project shared wall error:', error);
        return res.status(500).json({ success: false, message: 'Unable to update shared wall.' });
    }
};

// ==========================================
// SAVE FLOOR PLAN CUSTOMIZATION (DOORS, WINDOWS, SHARED WALLS ONLY)
// PUT /api/customer/projects/:projectId/floors/:floorNumber/save-plan
// ==========================================
const saveFloorPlanCustomization = async (req, res) => {
    let transaction;
    try {
        const projectId = Number(req.params.projectId);
        const floorNumber = Number(req.params.floorNumber);
        const wallsPayload = req.body?.walls;

        if (![0, 1].includes(floorNumber) || !Array.isArray(wallsPayload)) {
            return res.status(400).json({
                success: false,
                message: 'Valid floorNumber (0 or 1) and walls array are required.',
            });
        }

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        const fRes = await pool.request()
            .input('VersionID', sql.Int, owned.VersionID)
            .input('FloorNumber', sql.Int, floorNumber)
            .query(`SELECT ProjectFloorID FROM dbo.ProjectFloors WHERE VersionID = @VersionID AND FloorNumber = @FloorNumber;`);
        const floor = fRes.recordset[0];
        if (!floor) return res.status(404).json({ success: false, message: 'Floor not found.' });

        const validWallsRes = await pool.request()
            .input('ProjectFloorID', sql.Int, floor.ProjectFloorID)
            .query(`SELECT ProjectWallID FROM dbo.ProjectWalls WHERE ProjectFloorID = @ProjectFloorID AND IsActive = 1;`);
        const allowedWallIds = new Set(validWallsRes.recordset.map((w) => w.ProjectWallID));

        transaction = new sql.Transaction(pool);
        await transaction.begin();

        for (const wItem of wallsPayload) {
            const wallId = Number(wItem.projectWallId);
            if (!allowedWallIds.has(wallId)) continue;

            // 1. Update shared wall thickness if this wall is shared
            if (wItem.sharedThickness === 9 || wItem.sharedThickness === 4.5 || wItem.sharedThickness === '9' || wItem.sharedThickness === '4.5') {
                const thk = Number(wItem.sharedThickness);
                await new sql.Request(transaction)
                    .input('WallID', sql.Int, wallId)
                    .input('Thk', sql.Decimal(5, 2), thk)
                    .query(`UPDATE dbo.ProjectWalls SET Thickness = @Thk, SharedThickness = @Thk WHERE ProjectWallID = @WallID;`);
            }

            // 2. Update open-wall status for shared connections or ProjectRoomWalls
            if (Array.isArray(wItem.sharedConnections) && wItem.sharedConnections.length > 0) {
                for (const sc of wItem.sharedConnections) {
                    const connId = Number(sc.connectionId);
                    if (!Number.isInteger(connId) || connId <= 0) continue;
                    const isOpen = Boolean(sc.isOpen);
                    await new sql.Request(transaction)
                        .input('ConnectionID', sql.Int, connId)
                        .input('VersionID', sql.Int, owned.VersionID)
                        .input('IsOpen', sql.Bit, isOpen)
                        .query(`
                            UPDATE dbo.ProjectSharedWallConnections
                            SET Room1IsOpen = @IsOpen, Room2IsOpen = @IsOpen
                            WHERE ConnectionID = @ConnectionID AND VersionID = @VersionID;
                        `);

                    if (wItem.sharedThickness === 9 || wItem.sharedThickness === 4.5 || wItem.sharedThickness === '9' || wItem.sharedThickness === '4.5') {
                        const thk = Number(wItem.sharedThickness);
                        await new sql.Request(transaction)
                            .input('ConnectionID', sql.Int, connId)
                            .input('VersionID', sql.Int, owned.VersionID)
                            .input('Thk', sql.Decimal(5, 2), thk)
                            .query(`
                                UPDATE PW
                                SET PW.Thickness = @Thk, PW.SharedThickness = @Thk
                                FROM dbo.ProjectWalls PW
                                INNER JOIN dbo.ProjectSharedWallConnections C
                                    ON (PW.ProjectWallID = C.Wall1ID OR PW.ProjectWallID = C.Wall2ID)
                                WHERE C.ConnectionID = @ConnectionID AND C.VersionID = @VersionID;
                            `);
                    }
                }
            } else if (wItem.isOpen !== undefined) {
                await new sql.Request(transaction)
                    .input('WallID', sql.Int, wallId)
                    .input('IsOpen', sql.Bit, Boolean(wItem.isOpen))
                    .query(`UPDATE dbo.ProjectRoomWalls SET IsOpen = @IsOpen WHERE ProjectWallID = @WallID;`);
            }

            // 3. Synchronize Doors & Windows on this wall
            if (Array.isArray(wItem.openings)) {
                await new sql.Request(transaction)
                    .input('WallID', sql.Int, wallId)
                    .query(`UPDATE dbo.ProjectOpenings SET IsActive = 0 WHERE ProjectWallID = @WallID;`);

                for (const op of wItem.openings) {
                    const opType = op.openingType === 'Window' ? 'Window' : op.openingType === 'Door' ? 'Door' : null;
                    const w = Number(op.width);
                    const h = Number(op.height);
                    if (!opType || !(w > 0) || !(h > 0)) continue;

                    await new sql.Request(transaction)
                        .input('ProjectWallID', sql.Int, wallId)
                        .input('OpeningType', sql.NVarChar(30), opType)
                        .input('OpeningName', sql.NVarChar(100), op.openingName || `${opType} ${w}x${h}`)
                        .input('Width', sql.Decimal(8, 2), w)
                        .input('Height', sql.Decimal(8, 2), h)
                        .input('Position', sql.Decimal(8, 2), Math.max(0, Number(op.position) || 0))
                        .query(`
                            INSERT INTO dbo.ProjectOpenings (ProjectWallID, OpeningType, OpeningName, Width, Height, Position, IsActive)
                            VALUES (@ProjectWallID, @OpeningType, @OpeningName, @Width, @Height, @Position, 1);
                        `);
                }
            }
        }

        await new sql.Request(transaction)
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, floor.ProjectFloorID)
            .input('ChangeDescription', sql.NVarChar(500), `Saved ${floorNumber === 0 ? 'Ground' : 'First'} Floor plan customizations (doors, windows, shared walls)`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'SaveFloorPlan', 'Floor', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        await transaction.commit();
        transaction = null;

        const bill = await generateOrRefreshProjectBill({
            projectId,
            customerId: owned.CustomerID,
            billScope: req.body?.billScope || null,
            isRefresh: false,
        });

        return res.status(200).json({
            success: true,
            message: `${floorNumber === 0 ? 'Ground' : 'First'} Floor plan saved and BOQ updated!`,
            bill,
        });
    } catch (error) {
        if (transaction) try { await transaction.rollback(); } catch {}
        console.error('Save floor plan customization error:', error);
        return res.status(500).json({ success: false, message: 'Unable to save floor plan customizations.' });
    }
};

// ==========================================
// CUSTOMIZATION: ROOF SLAB, FINISHING, MATERIAL QUALITY
// ==========================================
const updateProjectRoofSlab = async (req, res) => {
    try {
        const projectId = Number(req.params.projectId);
        const floorNumber = Number(req.params.floorNumber);
        const { length, width, slabThickness, steelDiameter, steelSpacing } = req.body || {};

        if (![0, 1].includes(floorNumber)) {
            return res.status(400).json({ success: false, message: 'Invalid floor number (0 or 1).' });
        }

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        const fRes = await pool.request()
            .input('VersionID', sql.Int, owned.VersionID)
            .input('FloorNumber', sql.Int, floorNumber)
            .query(`SELECT ProjectFloorID FROM dbo.ProjectFloors WHERE VersionID = @VersionID AND FloorNumber = @FloorNumber;`);
        const floor = fRes.recordset[0];
        if (!floor) return res.status(404).json({ success: false, message: 'Floor not found.' });

        const len = Number(length);
        const wid = Number(width);
        const thk = Number(slabThickness);
        const dia = Number(steelDiameter);
        const spc = Number(steelSpacing);

        if (!(len > 0) || !(wid > 0) || !(thk > 0) || !(dia > 0) || !(spc > 0)) {
            return res.status(400).json({ success: false, message: 'All roof/slab dimensions must be positive.' });
        }

        const existing = await pool.request()
            .input('ProjectFloorID', sql.Int, floor.ProjectFloorID)
            .query(`SELECT ProjectRoofSlabID FROM dbo.ProjectRoofSlabs WHERE ProjectFloorID = @ProjectFloorID;`);

        if (existing.recordset.length > 0) {
            await pool.request()
                .input('ProjectFloorID', sql.Int, floor.ProjectFloorID)
                .input('Length', sql.Decimal(10, 2), len)
                .input('Width', sql.Decimal(10, 2), wid)
                .input('SteelDiameter', sql.Int, dia)
                .input('SlabThickness', sql.Decimal(5, 2), thk)
                .input('SteelSpacing', sql.Decimal(5, 2), spc)
                .query(`
                    UPDATE dbo.ProjectRoofSlabs
                    SET Length = @Length, Width = @Width, SteelDiameter = @SteelDiameter, SlabThickness = @SlabThickness, SteelSpacing = @SteelSpacing, UpdatedAt = SYSDATETIME()
                    WHERE ProjectFloorID = @ProjectFloorID;
                `);
        } else {
            await pool.request()
                .input('ProjectFloorID', sql.Int, floor.ProjectFloorID)
                .input('Length', sql.Decimal(10, 2), len)
                .input('Width', sql.Decimal(10, 2), wid)
                .input('SteelDiameter', sql.Int, dia)
                .input('SlabThickness', sql.Decimal(5, 2), thk)
                .input('SteelSpacing', sql.Decimal(5, 2), spc)
                .query(`
                    INSERT INTO dbo.ProjectRoofSlabs (ProjectFloorID, Length, Width, SteelDiameter, SlabThickness, SteelSpacing)
                    VALUES (@ProjectFloorID, @Length, @Width, @SteelDiameter, @SlabThickness, @SteelSpacing);
                `);
        }

        await pool.request()
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, floor.ProjectFloorID)
            .input('ChangeDescription', sql.NVarChar(500), `Updated ${floorNumber === 0 ? 'Ground' : 'First'} Floor roof slab (${len}x${wid} ft, ${thk}" slab, ${dia}mm @ ${spc}")`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'UpdateRoofSlab', 'RoofSlab', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        return res.status(200).json({ success: true, message: 'Roof / slab details updated successfully.' });
    } catch (error) {
        console.error('Update project roof slab error:', error);
        return res.status(500).json({ success: false, message: 'Unable to update roof slab.' });
    }
};

const updateProjectFinishing = async (req, res) => {
    try {
        const projectId = Number(req.params.projectId);
        const floorNumber = Number(req.params.floorNumber);
        const rooms = req.body?.rooms;

        if (![0, 1].includes(floorNumber) || !Array.isArray(rooms)) {
            return res.status(400).json({ success: false, message: 'Floor number and rooms array are required.' });
        }

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        const fRes = await pool.request()
            .input('VersionID', sql.Int, owned.VersionID)
            .input('FloorNumber', sql.Int, floorNumber)
            .query(`SELECT ProjectFloorID FROM dbo.ProjectFloors WHERE VersionID = @VersionID AND FloorNumber = @FloorNumber;`);
        const floor = fRes.recordset[0];
        if (!floor) return res.status(404).json({ success: false, message: 'Floor not found.' });

        for (const rm of rooms) {
            const roomId = Number(rm.projectRoomId);
            if (!Number.isInteger(roomId) || roomId <= 0) continue;

            const exist = await pool.request()
                .input('ProjectRoomID', sql.Int, roomId)
                .query(`SELECT ProjectRoomFinishingID FROM dbo.ProjectRoomFinishing WHERE ProjectRoomID = @ProjectRoomID;`);

            if (exist.recordset.length > 0) {
                await pool.request()
                    .input('ProjectRoomID', sql.Int, roomId)
                    .input('FlooringMaterial', sql.NVarChar(80), rm.flooringMaterial || null)
                    .input('SkirtingMaterial', sql.NVarChar(80), rm.skirtingMaterial || null)
                    .input('WallTileMaterial', sql.NVarChar(80), rm.wallTileMaterial || null)
                    .input('WallTileHeight', sql.Decimal(10, 2), rm.wallTileHeight ? Number(rm.wallTileHeight) : null)
                    .input('PlasterRequired', sql.Bit, rm.plasterRequired !== false)
                    .input('CeilingType', sql.NVarChar(100), rm.ceilingType || null)
                    .input('WallPaint', sql.NVarChar(50), rm.wallPaint || null)
                    .input('DoorMaterial', sql.NVarChar(80), rm.doorMaterial || null)
                    .input('DoorPaint', sql.NVarChar(80), rm.doorPaint || null)
                    .input('WindowMaterial', sql.NVarChar(80), rm.windowMaterial || null)
                    .input('WindowPaint', sql.NVarChar(80), rm.windowPaint || null)
                    .input('Lights', sql.Int, rm.lights != null && rm.lights !== '' ? Number(rm.lights) : null)
                    .input('Fans', sql.Int, rm.fans != null && rm.fans !== '' ? Number(rm.fans) : null)
                    .input('Switches', sql.Int, rm.switches != null && rm.switches !== '' ? Number(rm.switches) : null)
                    .input('Sockets', sql.Int, rm.sockets != null && rm.sockets !== '' ? Number(rm.sockets) : null)
                    .input('ExhaustFans', sql.Int, rm.exhaustFans != null && rm.exhaustFans !== '' ? Number(rm.exhaustFans) : null)
                    .input('LightType', sql.NVarChar(80), rm.lightType || null)
                    .input('LightWire', sql.NVarChar(80), rm.lightWire || null)
                    .input('SocketWire', sql.NVarChar(80), rm.socketWire || null)
                    .input('ToiletQuantity', sql.Int, rm.toiletQuantity != null && rm.toiletQuantity !== '' ? Number(rm.toiletQuantity) : null)
                    .input('ToiletType', sql.NVarChar(100), rm.toiletType || null)
                    .input('WashBasinQuantity', sql.Int, rm.washBasinQuantity != null && rm.washBasinQuantity !== '' ? Number(rm.washBasinQuantity) : null)
                    .input('WashBasinType', sql.NVarChar(100), rm.washBasinType || null)
                    .input('ShowerQuantity', sql.Int, rm.showerQuantity != null && rm.showerQuantity !== '' ? Number(rm.showerQuantity) : null)
                    .input('ShowerType', sql.NVarChar(100), rm.showerType || null)
                    .input('HandBidetQuantity', sql.Int, rm.handBidetQuantity != null && rm.handBidetQuantity !== '' ? Number(rm.handBidetQuantity) : null)
                    .input('HandBidetType', sql.NVarChar(100), rm.handBidetType || null)
                    .input('BathroomTapsQuantity', sql.Int, rm.bathroomTapsQuantity != null && rm.bathroomTapsQuantity !== '' ? Number(rm.bathroomTapsQuantity) : null)
                    .input('BathroomTapsType', sql.NVarChar(100), rm.bathroomTapsType || null)
                    .input('KitchenSinkQuantity', sql.Int, rm.kitchenSinkQuantity != null && rm.kitchenSinkQuantity !== '' ? Number(rm.kitchenSinkQuantity) : null)
                    .input('KitchenSinkType', sql.NVarChar(100), rm.kitchenSinkType || null)
                    .input('KitchenPlatformLength', sql.Decimal(8, 2), rm.kitchenPlatformLength != null && rm.kitchenPlatformLength !== '' ? Number(rm.kitchenPlatformLength) : null)
                    .input('KitchenPlatformMaterial', sql.NVarChar(80), rm.kitchenPlatformMaterial || null)
                    .input('CabinetBaseLength', sql.Decimal(8, 2), rm.cabinetBaseLength != null && rm.cabinetBaseLength !== '' ? Number(rm.cabinetBaseLength) : null)
                    .input('CabinetWallLength', sql.Decimal(8, 2), rm.cabinetWallLength != null && rm.cabinetWallLength !== '' ? Number(rm.cabinetWallLength) : null)
                    .input('CabinetMaterial', sql.NVarChar(80), rm.cabinetMaterial || null)
                    .input('CabinetFinish', sql.NVarChar(80), rm.cabinetFinish || null)
                    .input('KitchenTapsQuantity', sql.Int, rm.kitchenTapsQuantity != null && rm.kitchenTapsQuantity !== '' ? Number(rm.kitchenTapsQuantity) : null)
                    .input('KitchenTapsType', sql.NVarChar(100), rm.kitchenTapsType || null)
                    .query(`
                        UPDATE dbo.ProjectRoomFinishing
                        SET FlooringMaterial = @FlooringMaterial,
                            SkirtingMaterial = @SkirtingMaterial,
                            WallTileMaterial = @WallTileMaterial,
                            WallTileHeight = @WallTileHeight,
                            PlasterRequired = @PlasterRequired,
                            CeilingType = @CeilingType,
                            WallPaint = @WallPaint,
                            DoorMaterial = @DoorMaterial,
                            DoorPaint = @DoorPaint,
                            WindowMaterial = @WindowMaterial,
                            WindowPaint = @WindowPaint,
                            Lights = @Lights,
                            Fans = @Fans,
                            Switches = @Switches,
                            Sockets = @Sockets,
                            ExhaustFans = @ExhaustFans,
                            LightType = @LightType,
                            LightWire = @LightWire,
                            SocketWire = @SocketWire,
                            ToiletQuantity = @ToiletQuantity,
                            ToiletType = @ToiletType,
                            WashBasinQuantity = @WashBasinQuantity,
                            WashBasinType = @WashBasinType,
                            ShowerQuantity = @ShowerQuantity,
                            ShowerType = @ShowerType,
                            HandBidetQuantity = @HandBidetQuantity,
                            HandBidetType = @HandBidetType,
                            BathroomTapsQuantity = @BathroomTapsQuantity,
                            BathroomTapsType = @BathroomTapsType,
                            KitchenSinkQuantity = @KitchenSinkQuantity,
                            KitchenSinkType = @KitchenSinkType,
                            KitchenPlatformLength = @KitchenPlatformLength,
                            KitchenPlatformMaterial = @KitchenPlatformMaterial,
                            CabinetBaseLength = @CabinetBaseLength,
                            CabinetWallLength = @CabinetWallLength,
                            CabinetMaterial = @CabinetMaterial,
                            CabinetFinish = @CabinetFinish,
                            KitchenTapsQuantity = @KitchenTapsQuantity,
                            KitchenTapsType = @KitchenTapsType,
                            UpdatedAt = SYSDATETIME()
                        WHERE ProjectRoomID = @ProjectRoomID;
                    `);
            }
        }

        await pool.request()
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, floor.ProjectFloorID)
            .input('ChangeDescription', sql.NVarChar(500), `Updated ${floorNumber === 0 ? 'Ground' : 'First'} Floor finishing selections`)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'UpdateFinishing', 'Finishing', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        let bill = null;
        if (req.body?.updateBoq) {
            bill = await generateOrRefreshProjectBill({
                projectId,
                customerId: owned.CustomerID,
                billScope: 'full',
                isRefresh: false,
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Floor finishing updated and BOQ synced successfully.',
            bill,
        });
    } catch (error) {
        console.error('Update project finishing error:', error);
        return res.status(500).json({ success: false, message: 'Unable to update finishing details.' });
    }
};

const saveProjectMaterialSelections = async (req, res) => {
    let transaction;
    try {
        const projectId = Number(req.params.projectId);
        const selections = req.body?.selections; // [{ materialId, qualityId }]

        if (!Array.isArray(selections) || selections.length === 0) {
            return res.status(400).json({ success: false, message: 'Material quality selections are required.' });
        }

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        transaction = new sql.Transaction(pool);
        await transaction.begin();

        for (const s of selections) {
            const mId = Number(s.materialId);
            const qId = Number(s.qualityId);
            if (!Number.isInteger(mId) || !Number.isInteger(qId)) continue;

            const exist = await new sql.Request(transaction)
                .input('VersionID', sql.Int, owned.VersionID)
                .input('MaterialID', sql.Int, mId)
                .query(`SELECT SelectionID FROM dbo.ProjectMaterialSelections WHERE VersionID = @VersionID AND MaterialID = @MaterialID;`);

            if (exist.recordset.length > 0) {
                await new sql.Request(transaction)
                    .input('SelectionID', sql.Int, exist.recordset[0].SelectionID)
                    .input('QualityID', sql.Int, qId)
                    .query(`UPDATE dbo.ProjectMaterialSelections SET QualityID = @QualityID, SelectedAt = SYSDATETIME() WHERE SelectionID = @SelectionID;`);
            } else {
                await new sql.Request(transaction)
                    .input('VersionID', sql.Int, owned.VersionID)
                    .input('MaterialID', sql.Int, mId)
                    .input('QualityID', sql.Int, qId)
                    .query(`INSERT INTO dbo.ProjectMaterialSelections (VersionID, MaterialID, QualityID) VALUES (@VersionID, @MaterialID, @QualityID);`);
            }
        }

        await new sql.Request(transaction)
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, owned.VersionID)
            .input('ChangeDescription', sql.NVarChar(500), 'Updated material quality class selections (Class A / B / C)')
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'UpdateQuality', 'MaterialSelection', @EntityID, @ChangeDescription);
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        await transaction.commit();
        transaction = null;

        const bill = await generateOrRefreshProjectBill({
            projectId,
            customerId: owned.CustomerID,
            preferredVendorId: req.body?.vendorId || null,
            preferredVendorByCategory: req.body?.vendorByCategory || {},
            billScope: req.body?.billScope || null,
            isRefresh: false,
        });

        return res.status(200).json({
            success: true,
            message: 'Material classes saved and bill generated.',
            bill,
        });
    } catch (error) {
        if (transaction) try { await transaction.rollback(); } catch {}
        console.error('Save project material selections error:', error);
        return res.status(500).json({ success: false, message: 'Unable to save material quality selections.' });
    }
};

// ==========================================
// BILL GENERATION & REFRESH BILL
// ==========================================
const getProjectBill = async (req, res) => {
    try {
        const customer = await getCustomerProfileRow(req.user.userId);
        if (!customer) return res.status(404).json({ success: false, message: 'Customer profile not found.' });

        const projectId = Number(req.params.projectId);
        const preferredVendorId = req.query.vendorId ? Number(req.query.vendorId) : null;
        let preferredVendorByCategory = null;
        if (req.query.vendorByCategory) {
            try {
                preferredVendorByCategory = JSON.parse(String(req.query.vendorByCategory));
            } catch {}
        }
        const billScope = req.query.billScope || null;

        const bill = await generateOrRefreshProjectBill({
            projectId,
            customerId: customer.CustomerID,
            preferredVendorId,
            preferredVendorByCategory,
            billScope,
            isRefresh: false,
        });

        return res.status(200).json({ success: true, bill });
    } catch (error) {
        console.error('Get project bill error:', error);
        return res.status(500).json({ success: false, message: error.message || 'Unable to load project bill.' });
    }
};

const refreshProjectBill = async (req, res) => {
    try {
        const customer = await getCustomerProfileRow(req.user.userId);
        if (!customer) return res.status(404).json({ success: false, message: 'Customer profile not found.' });

        const projectId = Number(req.params.projectId);
        const preferredVendorId = req.body?.vendorId ? Number(req.body.vendorId) : null;
        const preferredVendorByCategory =
            req.body?.vendorByCategory && typeof req.body.vendorByCategory === 'object'
                ? req.body.vendorByCategory
                : null;
        const billScope = req.body?.billScope || null;

        const bill = await generateOrRefreshProjectBill({
            projectId,
            customerId: customer.CustomerID,
            preferredVendorId,
            preferredVendorByCategory,
            billScope,
            isRefresh: true,
        });

        return res.status(200).json({
            success: true,
            message: 'Bill refreshed with latest vendor prices and nearest vendor recommendation.',
            bill,
        });
    } catch (error) {
        console.error('Refresh project bill error:', error);
        return res.status(500).json({ success: false, message: error.message || 'Unable to refresh bill.' });
    }
};

// ==========================================
// LABOR SELECTIONS (DEHARI VS THEKA — SEPARATE GRAY & FINISHING, FLOOR-WISE)
// PUT /api/customer/projects/:projectId/labor-selections
// ==========================================
const updateProjectLaborSelections = async (req, res) => {
    try {
        const projectId = Number(req.params.projectId);
        const selections = req.body?.selections;
        const billScope = req.body?.billScope || null;

        if (!Array.isArray(selections)) {
            return res.status(400).json({ success: false, message: 'selections array is required.' });
        }

        const pool = await poolPromise;
        const owned = await getOwnedProjectVersion(pool, req.user.userId, projectId);
        if (!owned) return res.status(404).json({ success: false, message: 'Project not found.' });

        for (const s of selections) {
            const scope = s.workScope === 'Finishing' ? 'Finishing' : 'GrayStructure';
            const fl = Number(s.floorNumber) === 1 ? 1 : 0;
            const mode = ['Dehari', 'Theka', 'None'].includes(s.laborMode) ? s.laborMode : 'None';
            const workers = Math.max(1, Number(s.workersCount || 1));
            const days = Math.max(1, Number(s.daysCount || 1));
            const helpers = Math.max(0, Number(s.helperCount || 0));
            const selVendorId = s.selectedVendorId ? Number(s.selectedVendorId) : null;

            const exist = await pool.request()
                .input('VersionID', sql.Int, owned.VersionID)
                .input('WorkScope', sql.NVarChar(20), scope)
                .input('FloorNumber', sql.Int, fl)
                .query(`
                    SELECT ProjectLaborID
                    FROM dbo.ProjectLaborSelections
                    WHERE VersionID = @VersionID AND WorkScope = @WorkScope AND FloorNumber = @FloorNumber;
                `);

            if (exist.recordset.length > 0) {
                await pool.request()
                    .input('ProjectLaborID', sql.Int, exist.recordset[0].ProjectLaborID)
                    .input('LaborMode', sql.NVarChar(20), mode)
                    .input('SelectedVendorID', sql.Int, selVendorId)
                    .input('WorkersCount', sql.Int, workers)
                    .input('DaysCount', sql.Int, days)
                    .input('HelperCount', sql.Int, helpers)
                    .query(`
                        UPDATE dbo.ProjectLaborSelections
                        SET LaborMode = @LaborMode,
                            SelectedVendorID = @SelectedVendorID,
                            WorkersCount = @WorkersCount,
                            DaysCount = @DaysCount,
                            HelperCount = @HelperCount,
                            UpdatedAt = SYSDATETIME()
                        WHERE ProjectLaborID = @ProjectLaborID;
                    `);
            } else {
                await pool.request()
                    .input('ProjectID', sql.Int, projectId)
                    .input('VersionID', sql.Int, owned.VersionID)
                    .input('WorkScope', sql.NVarChar(20), scope)
                    .input('FloorNumber', sql.Int, fl)
                    .input('LaborMode', sql.NVarChar(20), mode)
                    .input('SelectedVendorID', sql.Int, selVendorId)
                    .input('WorkersCount', sql.Int, workers)
                    .input('DaysCount', sql.Int, days)
                    .input('HelperCount', sql.Int, helpers)
                    .query(`
                        INSERT INTO dbo.ProjectLaborSelections (
                            ProjectID, VersionID, WorkScope, FloorNumber, LaborMode,
                            SelectedVendorID, WorkersCount, DaysCount, HelperCount
                        )
                        VALUES (
                            @ProjectID, @VersionID, @WorkScope, @FloorNumber, @LaborMode,
                            @SelectedVendorID, @WorkersCount, @DaysCount, @HelperCount
                        );
                    `);
            }
        }

        await pool.request()
            .input('ProjectID', sql.Int, projectId)
            .input('VersionID', sql.Int, owned.VersionID)
            .input('EntityID', sql.Int, projectId)
            .query(`
                INSERT INTO dbo.CustomizationHistory (ProjectID, VersionID, ActionType, EntityType, EntityID, ChangeDescription)
                VALUES (@ProjectID, @VersionID, 'UpdateLabor', 'Labor', @EntityID, 'Updated floor-wise Dehari / Theka labor selection');
                UPDATE dbo.CustomerProjects SET UpdatedAt = SYSDATETIME() WHERE ProjectID = @ProjectID;
            `);

        const bill = await generateOrRefreshProjectBill({
            projectId,
            customerId: owned.CustomerID,
            billScope,
            isRefresh: false,
        });

        return res.status(200).json({
            success: true,
            message: 'Labor selection (Dehari / Theka) saved and bill updated!',
            bill,
        });
    } catch (error) {
        console.error('Update project labor selections error:', error);
        return res.status(500).json({ success: false, message: 'Unable to update labor selection.' });
    }
};

// ==========================================
// ORDERS & DELIVERIES (CUSTOMER - MULTI-VENDOR CATEGORY SUPPORT)
// ==========================================
const createCustomerOrder = async (req, res) => {
    let transaction;
    try {
        const customer = await getCustomerProfileRow(req.user.userId);
        if (!customer) return res.status(404).json({ success: false, message: 'Customer profile not found.' });

        const projectId = Number(req.params.projectId);
        const {
            categoryId,
            categoryIds,
            vendorId,
            vendorByCategory,
            fulfillmentType = 'VendorDelivery',
            deliveryAddress,
            billScope,
        } = req.body || {};

        if (!['VendorDelivery', 'SelfPickup'].includes(fulfillmentType)) {
            return res.status(400).json({ success: false, message: 'fulfillmentType must be VendorDelivery or SelfPickup.' });
        }

        // Determine selective category filter (when customer wants to order a single category like Steel)
        let targetCategoryIds = [];
        if (Array.isArray(categoryIds) && categoryIds.length > 0) {
            targetCategoryIds = categoryIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
        } else if (categoryId !== undefined && categoryId !== null && categoryId !== '') {
            const cNum = Number(categoryId);
            if (Number.isInteger(cNum) && cNum > 0) targetCategoryIds = [cNum];
        }

        // Refresh/generate bill for chosen category vendors to guarantee exact live prices
        const bill = await generateOrRefreshProjectBill({
            projectId,
            customerId: customer.CustomerID,
            preferredVendorId: vendorId ? Number(vendorId) : null,
            preferredVendorByCategory: vendorByCategory && typeof vendorByCategory === 'object' ? vendorByCategory : null,
            billScope: billScope || null,
            isRefresh: true,
        });

        const pool = await poolPromise;

        if (deliveryAddress) {
            await pool.request()
                .input('CustomerID', sql.Int, customer.CustomerID)
                .input('Address', sql.NVarChar(300), String(deliveryAddress).trim())
                .query(`UPDATE dbo.CustomerProfiles SET Address = @Address WHERE CustomerID = @CustomerID;`);
        }

        const boqItemsRes = await pool.request()
            .input('BOQVersionID', sql.Int, bill.boqVersionId)
            .query(`
                SELECT
                    BI.*,
                    M.CategoryID AS MaterialCategoryID,
                    M.MaterialName,
                    MQ.QualityName,
                    VM.AvailableQuantity AS LiveAvailableQty,
                    VM.IsAvailable AS LiveIsAvailable,
                    VP.ShopName,
                    VP.DeliveryBaseCharge,
                    MC.CategoryName
                FROM dbo.BOQItems BI
                INNER JOIN dbo.Materials M ON M.MaterialID = BI.MaterialID
                INNER JOIN dbo.MaterialQualities MQ ON MQ.QualityID = BI.QualityID
                INNER JOIN dbo.VendorMaterials VM ON VM.VendorMaterialID = BI.SelectedVendorMaterialID
                INNER JOIN dbo.VendorProfiles VP ON VP.VendorID = BI.SelectedVendorID
                LEFT JOIN dbo.MaterialCategories MC ON MC.CategoryID = M.CategoryID
                WHERE BI.BOQVersionID = @BOQVersionID
                  AND BI.SelectedVendorID IS NOT NULL
                  AND BI.SelectedVendorMaterialID IS NOT NULL
                  AND BI.RequiredQuantity > 0;
            `);

        let allOrderableItems = boqItemsRes.recordset || [];
        if (targetCategoryIds.length > 0) {
            allOrderableItems = allOrderableItems.filter((it) =>
                targetCategoryIds.includes(Number(it.MaterialCategoryID))
            );
        }
        if (vendorId) {
            const filterVid = Number(vendorId);
            allOrderableItems = allOrderableItems.filter((it) => Number(it.SelectedVendorID) === filterVid);
        }

        if (allOrderableItems.length === 0) {
            return res.status(400).json({
                success: false,
                message: targetCategoryIds.length > 0
                    ? 'No priced items found for the selected category.'
                    : 'No orderable vendor material items found in this BOQ.',
            });
        }

        // Validate live stock sufficiency aggregated per VendorMaterialID (across GF + FF)
        const demandByVmId = new Map();
        for (const it of allOrderableItems) {
            const vmId = Number(it.SelectedVendorMaterialID);
            const cur = demandByVmId.get(vmId) || {
                vendorMaterialId: vmId,
                materialName: it.MaterialName,
                qualityName: it.QualityName,
                unit: it.Unit,
                vendorShopName: it.ShopName,
                requestedQuantity: 0,
                availableQuantity: Number(it.LiveAvailableQty || 0),
                isAvailable: Boolean(it.LiveIsAvailable),
            };
            cur.requestedQuantity = Math.round((cur.requestedQuantity + Number(it.RequiredQuantity)) * 1000) / 1000;
            demandByVmId.set(vmId, cur);
        }

        const insufficientStock = [];
        for (const reqItem of demandByVmId.values()) {
            if (!reqItem.isAvailable || reqItem.availableQuantity < reqItem.requestedQuantity) {
                insufficientStock.push({
                    ...reqItem,
                    shortfall: Math.round((reqItem.requestedQuantity - reqItem.availableQuantity) * 1000) / 1000,
                });
            }
        }
        if (insufficientStock.length > 0) {
            const first = insufficientStock[0];
            return res.status(400).json({
                success: false,
                message: `Insufficient stock at ${first.vendorShopName} for ${first.materialName} (${first.qualityName}): required ${first.requestedQuantity} ${first.unit}, available ${first.availableQuantity} ${first.unit}.`,
                insufficientStock,
            });
        }

        // Group items by SelectedVendorID so each specialized vendor receives only their selected category items
        const byVendor = new Map();
        for (const it of allOrderableItems) {
            const vid = Number(it.SelectedVendorID);
            if (!byVendor.has(vid)) byVendor.set(vid, []);
            byVendor.get(vid).push(it);
        }

        // Map category vendor delivery charges from bill evaluation
        const delChargeByVendor = new Map();
        for (const cv of bill.categoryVendors || []) {
            if (cv.selectedVendor?.vendorId) {
                delChargeByVendor.set(Number(cv.selectedVendor.vendorId), Number(cv.selectedVendor.deliveryCharges || 0));
            }
        }

        transaction = new sql.Transaction(pool);
        await transaction.begin();

        // Reserve & deduct available quantity inside transaction
        for (const reqItem of demandByVmId.values()) {
            const updStock = await new sql.Request(transaction)
                .input('VendorMaterialID', sql.Int, reqItem.vendorMaterialId)
                .input('DeductQty', sql.Decimal(14, 3), reqItem.requestedQuantity)
                .query(`
                    UPDATE dbo.VendorMaterials
                    SET AvailableQuantity = AvailableQuantity - @DeductQty,
                        LastUpdated = SYSDATETIME()
                    WHERE VendorMaterialID = @VendorMaterialID
                      AND IsAvailable = 1
                      AND AvailableQuantity >= @DeductQty;
                    SELECT @@ROWCOUNT AS affected;
                `);
            if (!updStock.recordset[0]?.affected) {
                await transaction.rollback();
                transaction = null;
                return res.status(400).json({
                    success: false,
                    message: `Stock changed for ${reqItem.materialName} (${reqItem.qualityName}) at ${reqItem.vendorShopName}. Please refresh your bill.`,
                });
            }
        }

        const createdOrders = [];
        let idx = 1;
        const baseTs = Date.now().toString().slice(-6);

        for (const [vId, vItems] of byVendor.entries()) {
            const subtotal = vItems.reduce((s, it) => s + Number(it.TotalAmount), 0);
            const delCharge = fulfillmentType === 'SelfPickup'
                ? 0
                : delChargeByVendor.get(vId) ?? Number(vItems[0].DeliveryBaseCharge || 500);
            const grandTotal = Math.round((subtotal + delCharge) * 100) / 100;
            const orderNumber = byVendor.size > 1 ? `BM-${baseTs}-${projectId}-${idx}` : `BM-${baseTs}-${projectId}`;
            idx += 1;

            const ordIns = await new sql.Request(transaction)
                .input('BOQVersionID', sql.Int, bill.boqVersionId)
                .input('CustomerID', sql.Int, customer.CustomerID)
                .input('VendorID', sql.Int, vId)
                .input('OrderNumber', sql.NVarChar(50), orderNumber)
                .input('FulfillmentType', sql.NVarChar(30), fulfillmentType)
                .input('Subtotal', sql.Decimal(14, 2), Math.round(subtotal * 100) / 100)
                .input('DeliveryCharges', sql.Decimal(14, 2), delCharge)
                .input('GrandTotal', sql.Decimal(14, 2), grandTotal)
                .query(`
                    INSERT INTO dbo.Orders (
                        BOQVersionID, CustomerID, VendorID, OrderNumber,
                        FulfillmentType, Subtotal, DeliveryCharges, GrandTotal, OrderStatus
                    )
                    OUTPUT INSERTED.OrderID
                    VALUES (
                        @BOQVersionID, @CustomerID, @VendorID, @OrderNumber,
                        @FulfillmentType, @Subtotal, @DeliveryCharges, @GrandTotal, 'Pending'
                    );
                `);
            const orderId = ordIns.recordset[0].OrderID;

            for (const item of vItems) {
                await new sql.Request(transaction)
                    .input('OrderID', sql.Int, orderId)
                    .input('BOQItemID', sql.Int, item.BOQItemID)
                    .input('VendorMaterialID', sql.Int, item.SelectedVendorMaterialID)
                    .input('MaterialID', sql.Int, item.MaterialID)
                    .input('QualityID', sql.Int, item.QualityID)
                    .input('Quantity', sql.Decimal(14, 3), item.RequiredQuantity)
                    .input('Unit', sql.NVarChar(30), item.Unit)
                    .input('UnitPrice', sql.Decimal(14, 2), item.UnitRate)
                    .input('TotalAmount', sql.Decimal(14, 2), item.TotalAmount)
                    .query(`
                        INSERT INTO dbo.OrderItems (
                            OrderID, BOQItemID, VendorMaterialID, MaterialID,
                            QualityID, Quantity, Unit, UnitPrice, TotalAmount
                        )
                        VALUES (
                            @OrderID, @BOQItemID, @VendorMaterialID, @MaterialID,
                            @QualityID, @Quantity, @Unit, @UnitPrice, @TotalAmount
                        );
                    `);
            }

            await new sql.Request(transaction)
                .input('OrderID', sql.Int, orderId)
                .input('NewStatus', sql.NVarChar(30), 'Pending')
                .input('Remarks', sql.NVarChar(300), 'Order placed by customer')
                .query(`
                    INSERT INTO dbo.OrderStatusHistory (OrderID, PreviousStatus, NewStatus, Remarks)
                    VALUES (@OrderID, NULL, @NewStatus, @Remarks);
                `);

            const delIns = await new sql.Request(transaction)
                .input('OrderID', sql.Int, orderId)
                .input('DeliveryCharges', sql.Decimal(12, 2), delCharge)
                .query(`
                    INSERT INTO dbo.Deliveries (OrderID, DeliveryCharges, DeliveryStatus)
                    OUTPUT INSERTED.DeliveryID
                    VALUES (@OrderID, @DeliveryCharges, 'Pending');
                `);

            await new sql.Request(transaction)
                .input('DeliveryID', sql.Int, delIns.recordset[0].DeliveryID)
                .input('Remarks', sql.NVarChar(300), 'Delivery request created')
                .query(`
                    INSERT INTO dbo.DeliveryStatusHistory (DeliveryID, PreviousStatus, NewStatus, Remarks)
                    VALUES (@DeliveryID, NULL, 'Pending', @Remarks);
                `);

            createdOrders.push({
                orderId,
                orderNumber,
                vendorId: vId,
                shopName: vItems[0].ShopName,
                categoryName: vItems[0].CategoryName || null,
                fulfillmentType,
                subtotal: Math.round(subtotal * 100) / 100,
                deliveryCharges: delCharge,
                grandTotal,
                orderStatus: 'Pending',
            });
        }

        await transaction.commit();
        transaction = null;

        return res.status(201).json({
            success: true,
            message: createdOrders.length > 1
                ? `${createdOrders.length} category vendor orders placed successfully!`
                : 'Delivery request placed successfully!',
            order: createdOrders[0],
            orders: createdOrders,
        });
    } catch (error) {
        if (transaction) try { await transaction.rollback(); } catch {}
        console.error('Create customer order error:', error);
        return res.status(500).json({ success: false, message: error.message || 'Unable to place delivery request.' });
    }
};

const getCustomerDeliveries = async (req, res) => {
    try {
        const customer = await getCustomerProfileRow(req.user.userId);
        if (!customer) return res.status(404).json({ success: false, message: 'Customer profile not found.' });

        const pool = await poolPromise;
        const result = await pool.request()
            .input('CustomerID', sql.Int, customer.CustomerID)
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
                    VP.VendorID AS vendorId,
                    VP.ShopName AS shopName,
                    VP.City AS vendorCity,
                    VP.ShopAddress AS shopAddress,
                    VP.PrimaryCategoryID AS primaryCategoryId,
                    MC.CategoryName AS categoryName,
                    VU.Phone AS vendorPhone,
                    CP.ProjectID AS projectId,
                    CP.ProjectName AS projectName,
                    D.DeliveryID AS deliveryId,
                    D.DeliveryStatus AS deliveryStatus,
                    D.VehicleID AS vehicleId,
                    D.VehicleName AS vehicleName,
                    D.DeliveryPersonName AS deliveryPersonName,
                    D.DeliveryPersonPhone AS deliveryPersonPhone,
                    D.VehicleNumber AS vehicleNumber,
                    D.VehicleType AS vehicleType,
                    D.ExpectedDeliveryDate AS expectedDeliveryDate,
                    D.DeliveryTimeSlot AS deliveryTimeSlot,
                    D.ActualDeliveryDate AS actualDeliveryDate,
                    (SELECT COUNT(*) FROM dbo.OrderItems OI WHERE OI.OrderID = O.OrderID) AS itemsCount
                FROM dbo.Orders O
                INNER JOIN dbo.VendorProfiles VP ON VP.VendorID = O.VendorID
                LEFT JOIN dbo.MaterialCategories MC ON MC.CategoryID = VP.PrimaryCategoryID
                INNER JOIN dbo.Users VU ON VU.UserID = VP.UserID
                INNER JOIN dbo.BOQVersions BV ON BV.BOQVersionID = O.BOQVersionID
                INNER JOIN dbo.CustomerProjects CP ON CP.ProjectID = BV.ProjectID
                LEFT JOIN dbo.Deliveries D ON D.OrderID = O.OrderID
                WHERE O.CustomerID = @CustomerID
                ORDER BY O.OrderDate DESC, O.OrderID DESC;
            `);

        return res.status(200).json({
            success: true,
            deliveries: result.recordset || [],
        });
    } catch (error) {
        console.error('Get customer deliveries error:', error);
        return res.status(500).json({ success: false, message: 'Unable to load deliveries.' });
    }
};

const getCustomerDeliveryDetails = async (req, res) => {
    try {
        const customer = await getCustomerProfileRow(req.user.userId);
        if (!customer) return res.status(404).json({ success: false, message: 'Customer profile not found.' });

        const orderId = Number(req.params.orderId);
        const pool = await poolPromise;

        const resData = await pool.request()
            .input('OrderID', sql.Int, orderId)
            .input('CustomerID', sql.Int, customer.CustomerID)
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
                    VP.ShopName AS shopName,
                    VP.City AS vendorCity,
                    VP.ShopAddress AS shopAddress,
                    MC.CategoryName AS categoryName,
                    VU.Phone AS vendorPhone,
                    CP.ProjectID AS projectId,
                    CP.ProjectName AS projectName
                FROM dbo.Orders O
                INNER JOIN dbo.VendorProfiles VP ON VP.VendorID = O.VendorID
                LEFT JOIN dbo.MaterialCategories MC ON MC.CategoryID = VP.PrimaryCategoryID
                INNER JOIN dbo.Users VU ON VU.UserID = VP.UserID
                INNER JOIN dbo.BOQVersions BV ON BV.BOQVersionID = O.BOQVersionID
                INNER JOIN dbo.CustomerProjects CP ON CP.ProjectID = BV.ProjectID
                WHERE O.OrderID = @OrderID AND O.CustomerID = @CustomerID;

                SELECT
                    OI.OrderItemID AS orderItemId,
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

                SELECT OrderStatusHistoryID AS id, PreviousStatus AS previousStatus, NewStatus AS newStatus, ChangedAt AS changedAt, Remarks AS remarks
                FROM dbo.OrderStatusHistory WHERE OrderID = @OrderID ORDER BY ChangedAt ASC;
            `);

        const order = resData.recordsets[0][0];
        if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });

        const del = resData.recordsets[2][0] || null;
        let deliveryHistory = [];
        if (del) {
            const dh = await pool.request()
                .input('DeliveryID', sql.Int, del.DeliveryID)
                .query(`SELECT DeliveryStatusHistoryID AS id, PreviousStatus AS previousStatus, NewStatus AS newStatus, ChangedAt AS changedAt, Remarks AS remarks FROM dbo.DeliveryStatusHistory WHERE DeliveryID = @DeliveryID ORDER BY ChangedAt ASC;`);
            deliveryHistory = dh.recordset || [];
        }

        return res.status(200).json({
            success: true,
            order,
            items: resData.recordsets[1] || [],
            delivery: del,
            orderHistory: resData.recordsets[3] || [],
            deliveryHistory,
        });
    } catch (error) {
        console.error('Get customer delivery details error:', error);
        return res.status(500).json({ success: false, message: 'Unable to load delivery details.' });
    }
};

module.exports = {
    getDashboard,
    getCustomerProfile,
    updateCustomerProfile,
    getCustomerPlotOptions,
    getCustomerDesigns,
    getCustomerDesignDetails,
    getCustomerDesignFile,
    getMaterialCatalog,
    createCustomerProject,
    getCustomerProjects,
    getCustomerProjectDetails,
    addProjectRoom,
    updateProjectRoom,
    mergeProjectRooms,
    updateProjectWall,
    addProjectOpening,
    updateProjectOpening,
    deleteProjectOpening,
    saveProjectSharedWall,
    saveFloorPlanCustomization,
    updateProjectRoofSlab,
    updateProjectFinishing,
    saveProjectMaterialSelections,
    updateProjectLaborSelections,
    getProjectBill,
    refreshProjectBill,
    createCustomerOrder,
    getCustomerDeliveries,
    getCustomerDeliveryDetails,
};
