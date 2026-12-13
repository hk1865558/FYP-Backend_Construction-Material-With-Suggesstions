
const { sql, poolPromise } = require('../config/db');

// ==========================================
// GET ARCHITECT ID
// ==========================================

const getArchitectId = async (userId) => {
    const pool = await poolPromise;

    const result = await pool.request()
        .input('UserID', sql.Int, userId)
        .query(`
            SELECT ArchitectID
            FROM dbo.ArchitectProfiles
            WHERE UserID = @UserID
        `);

    return result.recordset[0]?.ArchitectID || null;
};


// ==========================================
// GET FLOOR FOR AN UNPUBLISHED DESIGN
// FloorNumber: 0 = Ground Floor
// FloorNumber: 1 = First Floor
// ==========================================

const getDesignFloor = async (
    request,
    designId,
    floorNumber,
    architectId
) => {
    const result = await request
        .input('DesignID', sql.Int, designId)
        .input('ArchitectID', sql.Int, architectId)
        .input('FloorNumber', sql.Int, floorNumber)
        .query(`
            SELECT
                DF.FloorID,
                DF.FloorNumber,
                DF.FloorName,
                DF.WallHeight,
                DF.NormalWallThickness
            FROM dbo.DesignFloors DF
            INNER JOIN dbo.HouseDesigns HD
                ON HD.DesignID = DF.DesignID
            WHERE DF.DesignID = @DesignID
              AND DF.FloorNumber = @FloorNumber
              AND HD.ArchitectID = @ArchitectID
              AND HD.IsPublished = 0;
        `);

    return result.recordset[0] || null;
};


// ==========================================
// GET FLOOR FINISHING
// GET /designs/:designId/floors/:floorNumber/finishing
// ==========================================

const getFloorFinishing = async (req, res) => {
    try {
        const designId = Number(req.params.designId);
        const floorNumber = Number(req.params.floorNumber);

        if (
            !Number.isInteger(designId) ||
            designId <= 0 ||
            ![0, 1].includes(floorNumber)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design or floor number.'
            });
        }

        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        const floor = await getDesignFloor(
            pool.request(),
            designId,
            floorNumber,
            architectId
        );

        if (!floor) {
            return res.status(404).json({
                success: false,
                message: 'Floor not found for this architect or design is not editable.'
            });
        }

        const result = await pool.request()
            .input('DesignID', sql.Int, designId)
            .input('FloorID', sql.Int, floor.FloorID)
            .query(`
                SELECT
                    DF.FloorID,
                    DF.FloorName,
                    DF.FloorNumber,
                    DF.WallHeight,
                    DF.NormalWallThickness,

                    DR.RoomID,
                    DR.RoomName,
                    DR.RoomType,
                    DR.Length,
                    DR.Width,

                    RF.RoomFinishingID,

                    RF.FlooringMaterial,
                    RF.SkirtingMaterial,

                    RF.WallTileMaterial,
                    RF.WallTileHeight,

                    RF.PlasterRequired,
                    RF.PlasterHeight,
                    RF.CeilingType,
                    RF.WallPaint,

                    RF.DoorMaterial,
                    RF.DoorPaint,

                    RF.WindowMaterial,
                    RF.WindowPaint,
                    RF.WindowGrid,
                    RF.GlassType

                FROM dbo.DesignFloors DF

                INNER JOIN dbo.DesignRooms DR
                    ON DR.FloorID = DF.FloorID

                LEFT JOIN dbo.DesignRoomFinishing RF
                    ON RF.DesignID = DF.DesignID
                    AND RF.FloorID = DF.FloorID
                    AND RF.RoomID = DR.RoomID

                WHERE DF.DesignID = @DesignID
                  AND DF.FloorID = @FloorID

                ORDER BY DR.RoomID;
            `);

        const settings = {
            floorId: floor.FloorID,
            floorNumber: floor.FloorNumber,
            floorName: floor.FloorName,

            wallHeight:
                floor.WallHeight == null
                    ? ''
                    : String(floor.WallHeight),

            defaultWallThickness:
                floor.NormalWallThickness == null
                    ? ''
                    : String(floor.NormalWallThickness)
        };

        const rooms = result.recordset.map(row => ({
            roomId: row.RoomID,
            roomName: row.RoomName,
            roomType: row.RoomType,

            length: row.Length,
            width: row.Width,

            flooringMaterial: row.FlooringMaterial || '',
            skirtingMaterial: row.SkirtingMaterial || '',

            wallTileMaterial: row.WallTileMaterial || '',

            wallTileHeight:
                row.WallTileHeight == null
                    ? ''
                    : String(row.WallTileHeight),

            plasterRequired: Boolean(row.PlasterRequired),

            plasterHeight:
                row.PlasterHeight == null
                    ? ''
                    : String(row.PlasterHeight),

            ceilingType: row.CeilingType || '',

            wallPaint: row.WallPaint || '',

            doorMaterial: row.DoorMaterial || '',
            doorPaint: row.DoorPaint || '',

            windowMaterial: row.WindowMaterial || '',
            windowPaint: row.WindowPaint || '',

            windowGrid:
                row.WindowGrid == null
                    ? null
                    : Boolean(row.WindowGrid),

            glassType: row.GlassType || ''
        }));

        return res.status(200).json({
            success: true,
            settings,
            rooms
        });

    } catch (error) {
        console.error('Get floor finishing error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to load floor finishing details.',
            error: error.message
        });
    }
};


// ==========================================
// SAVE FLOOR FINISHING
// PUT /designs/:designId/floors/:floorNumber/finishing
// ==========================================


const saveFloorFinishing = async (req, res) => {
    try {
        const designId = Number(req.params.designId);
        const floorNumber = Number(req.params.floorNumber);

        const {
            wallHeight,
            defaultWallThickness,
            rooms
        } = req.body || {};

        // ======================================
        // 1. VALIDATE DESIGN AND FLOOR
        // ======================================

        if (
            !Number.isInteger(designId) ||
            designId <= 0 ||
            ![0, 1].includes(floorNumber)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design or floor number.'
            });
        }

        if (!Array.isArray(rooms) || rooms.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'At least one room is required.'
            });
        }

        // ======================================
        // 2. VALIDATE FLOOR DIMENSIONS
        // ======================================

        const normalizeDimension = (value, fieldName) => {
            if (value === '' || value == null) {
                return null;
            }

            const number = Number(value);

            if (
                !Number.isFinite(number) ||
                number <= 0
            ) {
                throw new Error(
                    `${fieldName} must be greater than zero.`
                );
            }

            return number;
        };

        const normalizedHeight = normalizeDimension(
            wallHeight,
            'Wall height'
        );

        const normalizedThickness = normalizeDimension(
            defaultWallThickness,
            'Default wall thickness'
        );

        // ======================================
        // 3. VERIFY ARCHITECT AND FLOOR
        // ======================================

        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        const floor = await getDesignFloor(
            pool.request(),
            designId,
            floorNumber,
            architectId
        );

        if (!floor) {
            return res.status(404).json({
                success: false,
                message: 'Floor not found for this architect or design is not editable.'
            });
        }

        // ======================================
        // 4. VALIDATE ROOM IDS
        // ======================================

        const roomIds = rooms.map(room => Number(room.roomId));

        if (
            roomIds.some(
                id => !Number.isInteger(id) || id <= 0
            )
        ) {
            return res.status(400).json({
                success: false,
                message: 'Every room must contain a valid Room ID.'
            });
        }

        if (new Set(roomIds).size !== roomIds.length) {
            return res.status(400).json({
                success: false,
                message: 'Duplicate room IDs are not allowed.'
            });
        }

        const ownedRooms = await pool.request()
            .input('FloorID', sql.Int, floor.FloorID)
            .query(`
                SELECT RoomID
                FROM dbo.DesignRooms
                WHERE FloorID = @FloorID;
            `);

        const allowedIds = new Set(
            ownedRooms.recordset.map(room => room.RoomID)
        );

        if (
            roomIds.length !== allowedIds.size ||
            roomIds.some(id => !allowedIds.has(id))
        ) {
            return res.status(400).json({
                success: false,
                message: 'All rooms belonging to this floor must be submitted.'
            });
        }

        // ======================================
        // 5. VALIDATION HELPERS
        // ======================================

        const text = (value, max, fieldName) => {
            if (value == null || value === '') {
                return null;
            }

            if (
                typeof value !== 'string' ||
                value.trim().length > max
            ) {
                throw new Error(
                    `${fieldName} has an invalid value.`
                );
            }

            return value.trim();
        };

        const optionalNumber = (
            value,
            fieldName,
            allowZero = false
        ) => {
            if (value === '' || value == null) {
                return null;
            }

            const number = Number(value);

            if (
                !Number.isFinite(number) ||
                (allowZero ? number < 0 : number <= 0)
            ) {
                throw new Error(
                    `${fieldName} has an invalid value.`
                );
            }

            return number;
        };

        const toBooleanOrNull = (value, fieldName) => {
            if (value == null || value === '') {
                return null;
            }

            if (
                value === true ||
                value === 1 ||
                value === 'yes' ||
                value === 'true'
            ) {
                return true;
            }

            if (
                value === false ||
                value === 0 ||
                value === 'no' ||
                value === 'false'
            ) {
                return false;
            }

            throw new Error(
                `${fieldName} has an invalid value.`
            );
        };

        // ======================================
        // 6. PREPARE ALL ROOM DATA
        // ======================================

        const preparedRooms = rooms.map(room => ({
            roomId: Number(room.roomId),

            flooringMaterial: text(
                room.flooringMaterial,
                80,
                'Flooring material'
            ),

            skirtingMaterial: text(
                room.skirtingMaterial,
                80,
                'Skirting material'
            ),

            wallTileMaterial: text(
                room.wallTileMaterial,
                80,
                'Wall tile material'
            ),

            wallTileHeight: optionalNumber(
                room.wallTileHeight,
                'Wall tile height'
            ),

            plasterRequired:
                room.plasterRequired === true ||
                room.plasterRequired === 1 ||
                room.plasterRequired === 'true',

            plasterHeight: optionalNumber(
                room.plasterHeight,
                'Plaster height'
            ),

            ceilingType: text(
                room.ceilingType,
                100,
                'Ceiling type'
            ),

            wallPaint: text(
                room.wallPaint,
                50,
                'Wall paint'
            ),

            doorMaterial: text(
                room.doorMaterial,
                80,
                'Door material'
            ),

            doorPaint: text(
                room.doorPaint,
                80,
                'Door paint'
            ),

            windowMaterial: text(
                room.windowMaterial,
                80,
                'Window material'
            ),

            windowPaint: text(
                room.windowPaint,
                80,
                'Window paint'
            ),

            windowGrid: toBooleanOrNull(
                room.windowGrid,
                'Window grid'
            ),

            glassType: text(
                room.glassType,
                80,
                'Glass type'
            )
        }));

        // ======================================
        // 7. UPDATE FLOOR DIMENSIONS
        // Blank values preserve existing values.
        // ======================================

        await pool.request()
            .input('DesignID', sql.Int, designId)
            .input('FloorID', sql.Int, floor.FloorID)
            .input(
                'WallHeight',
                sql.Decimal(8, 2),
                normalizedHeight
            )
            .input(
                'NormalWallThickness',
                sql.Decimal(5, 2),
                normalizedThickness
            )
            .query(`
                UPDATE dbo.DesignFloors
                SET
                    WallHeight = COALESCE(
                        @WallHeight,
                        WallHeight
                    ),
                    NormalWallThickness = COALESCE(
                        @NormalWallThickness,
                        NormalWallThickness
                    )
                WHERE DesignID = @DesignID
                  AND FloorID = @FloorID;
            `);

        // ======================================
        // 8. UPDATE EXISTING / INSERT NEW RECORDS
        // ======================================

        for (const room of preparedRooms) {
            await pool.request()
                .input('DesignID', sql.Int, designId)
                .input('FloorID', sql.Int, floor.FloorID)
                .input('RoomID', sql.Int, room.roomId)

                .input(
                    'FlooringMaterial',
                    sql.NVarChar(80),
                    room.flooringMaterial
                )
                .input(
                    'SkirtingMaterial',
                    sql.NVarChar(80),
                    room.skirtingMaterial
                )
                .input(
                    'WallTileMaterial',
                    sql.NVarChar(80),
                    room.wallTileMaterial
                )
                .input(
                    'WallTileHeight',
                    sql.Decimal(10, 2),
                    room.wallTileHeight
                )
                .input(
                    'PlasterRequired',
                    sql.Bit,
                    room.plasterRequired
                )
                .input(
                    'PlasterHeight',
                    sql.Decimal(10, 2),
                    room.plasterHeight
                )
                .input(
                    'CeilingType',
                    sql.NVarChar(100),
                    room.ceilingType
                )
                .input(
                    'WallPaint',
                    sql.NVarChar(50),
                    room.wallPaint
                )
                .input(
                    'DoorMaterial',
                    sql.NVarChar(80),
                    room.doorMaterial
                )
                .input(
                    'DoorPaint',
                    sql.NVarChar(80),
                    room.doorPaint
                )
                .input(
                    'WindowMaterial',
                    sql.NVarChar(80),
                    room.windowMaterial
                )
                .input(
                    'WindowPaint',
                    sql.NVarChar(80),
                    room.windowPaint
                )
                .input(
                    'WindowGrid',
                    sql.Bit,
                    room.windowGrid
                )
                .input(
                    'GlassType',
                    sql.NVarChar(80),
                    room.glassType
                )

                .query(`
                    IF EXISTS (
                        SELECT 1
                        FROM dbo.DesignRoomFinishing
                        WHERE DesignID = @DesignID
                          AND FloorID = @FloorID
                          AND RoomID = @RoomID
                    )
                    BEGIN
                        UPDATE dbo.DesignRoomFinishing
                        SET
                            FlooringMaterial = @FlooringMaterial,
                            SkirtingMaterial = @SkirtingMaterial,

                            WallTileMaterial = @WallTileMaterial,
                            WallTileHeight = @WallTileHeight,

                            PlasterRequired = @PlasterRequired,
                            PlasterHeight = @PlasterHeight,
                            CeilingType = @CeilingType,
                            WallPaint = @WallPaint,

                            DoorMaterial = @DoorMaterial,
                            DoorPaint = @DoorPaint,

                            WindowMaterial = @WindowMaterial,
                            WindowPaint = @WindowPaint,
                            WindowGrid = @WindowGrid,
                            GlassType = @GlassType,

                            UpdatedAt = SYSDATETIME()

                        WHERE DesignID = @DesignID
                          AND FloorID = @FloorID
                          AND RoomID = @RoomID;
                    END
                    ELSE
                    BEGIN
                        INSERT INTO dbo.DesignRoomFinishing (
                            DesignID,
                            FloorID,
                            RoomID,

                            FlooringMaterial,
                            SkirtingMaterial,

                            WallTileMaterial,
                            WallTileHeight,

                            PlasterRequired,
                            PlasterHeight,
                            CeilingType,
                            WallPaint,

                            DoorMaterial,
                            DoorPaint,

                            WindowMaterial,
                            WindowPaint,
                            WindowGrid,
                            GlassType,

                            CreatedAt
                        )
                        VALUES (
                            @DesignID,
                            @FloorID,
                            @RoomID,

                            @FlooringMaterial,
                            @SkirtingMaterial,

                            @WallTileMaterial,
                            @WallTileHeight,

                            @PlasterRequired,
                            @PlasterHeight,
                            @CeilingType,
                            @WallPaint,

                            @DoorMaterial,
                            @DoorPaint,

                            @WindowMaterial,
                            @WindowPaint,
                            @WindowGrid,
                            @GlassType,

                            SYSDATETIME()
                        );
                    END
                `);
        }

        return res.status(200).json({
            success: true,
            message: 'Floor finishing details saved successfully.',
            floorId: floor.FloorID,
            floorNumber,
            roomCount: preparedRooms.length
        });

    } catch (error) {
        console.error('Save floor finishing error:', error);

        const isClientError =
            /invalid|greater than zero|must be|duplicate|all rooms/i.test(
                error.message
            );

        return res.status(isClientError ? 400 : 500).json({
            success: false,
            message: error.message ||
                'Unable to save floor finishing details.'
        });
    }
};

// ==========================================
// CALCULATE FINISHING BOQ
// POST /designs/:designId/finishing-boq/recalculate
// ==========================================


const getFinishingBOQ = async (req, res) => {
    const transaction = new sql.Transaction(await poolPromise);

    try {
        const designId = Number(req.params.designId);

        if (!Number.isInteger(designId) || designId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design ID.'
            });
        }

        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        // ======================================
        // VERIFY DESIGN OWNERSHIP
        // ======================================

        const ownership = await pool.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DesignID
                FROM dbo.HouseDesigns
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID
                  AND IsPublished = 0;
            `);

        if (!ownership.recordset.length) {
            return res.status(404).json({
                success: false,
                message: 'Unpublished design not found for this architect.'
            });
        }

        // ======================================
        // LOAD ROOM FINISHING
        // ======================================

        const roomsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    DF.FloorID,
                    DF.FloorNumber,
                    DF.WallHeight,

                    DR.RoomID,
                    DR.RoomName,
                    DR.Length,
                    DR.Width,

                    RF.FlooringMaterial,
                    RF.SkirtingMaterial,
                    RF.CeilingType,
                    RF.WallPaint,
                    RF.WallTileMaterial,
                    RF.WallTileHeight,
                    RF.PlasterRequired,
                    RF.PlasterHeight,
                    RF.DoorMaterial,
                    RF.DoorPaint,
                    RF.WindowMaterial

                FROM dbo.DesignFloors DF

                INNER JOIN dbo.DesignRooms DR
                    ON DR.FloorID = DF.FloorID

                LEFT JOIN dbo.DesignRoomFinishing RF
                    ON RF.DesignID = DF.DesignID
                    AND RF.FloorID = DF.FloorID
                    AND RF.RoomID = DR.RoomID

                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1)

                ORDER BY DF.FloorNumber, DR.RoomID;
            `);

        // ======================================
        // LOAD WALL DATA
        // ======================================

        const wallsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT DISTINCT
                    DF.FloorID,
                    DF.FloorNumber,
                    DF.WallHeight,

                    DW.WallID,
                    DW.Length,

                    DRW.RoomID,
                    DRW.SharedLength,

                    RF.WallPaint,
                    RF.WallTileMaterial,
                    RF.WallTileHeight,
                    RF.PlasterRequired,
                    RF.PlasterHeight,

                    DO.OpeningID,
                    DO.Width AS OpeningWidth,
                    DO.Height AS OpeningHeight

                FROM dbo.DesignFloors DF

                INNER JOIN dbo.DesignWalls DW
                    ON DW.FloorID = DF.FloorID

                LEFT JOIN dbo.DesignRoomWalls DRW
                    ON DRW.WallID = DW.WallID

                LEFT JOIN dbo.DesignRoomFinishing RF
                    ON RF.RoomID = DRW.RoomID
                    AND RF.FloorID = DF.FloorID
                    AND RF.DesignID = DF.DesignID

                LEFT JOIN dbo.DesignOpenings DO
                    ON DO.WallID = DW.WallID

                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1);
            `);

        // ======================================
        // LOAD OPENINGS
        // ======================================

        const openingsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT DISTINCT
                    DF.FloorID,
                    DF.FloorNumber,

                    DO.OpeningID,
                    DO.OpeningType,
                    DO.Width,
                    DO.Height,

                    RF.DoorMaterial,
                    RF.DoorPaint,
                    RF.WindowMaterial

                FROM dbo.DesignFloors DF

                INNER JOIN dbo.DesignWalls DW
                    ON DW.FloorID = DF.FloorID

                INNER JOIN dbo.DesignOpenings DO
                    ON DO.WallID = DW.WallID

                LEFT JOIN dbo.DesignRoomWalls DRW
                    ON DRW.WallID = DW.WallID

                LEFT JOIN dbo.DesignRoomFinishing RF
                    ON RF.RoomID = DRW.RoomID
                    AND RF.FloorID = DF.FloorID
                    AND RF.DesignID = DF.DesignID

                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1);
            `);

        // ======================================
        // LOAD BATHROOM / KITCHEN FITTINGS
        // ======================================

        const fittingsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    DF.FloorID,
                    DF.FloorNumber,
                    DR.RoomID,

                    BKF.ToiletQuantity,
                    BKF.ToiletType,

                    BKF.WashBasinQuantity,
                    BKF.WashBasinType,

                    BKF.ShowerQuantity,
                    BKF.ShowerType,

                    BKF.HandBidetQuantity,
                    BKF.HandBidetType,

                    BKF.BathroomTapsQuantity,
                    BKF.BathroomTapsType,

                    BKF.KitchenSinkQuantity,
                    BKF.KitchenSinkType,

                    BKF.KitchenPlatformLength,
                    BKF.KitchenPlatformMaterial,

                    BKF.CabinetBaseLength,
                    BKF.CabinetWallLength,
                    BKF.CabinetMaterial,
                    BKF.CabinetFinish,

                    BKF.KitchenTapsQuantity,
                    BKF.KitchenTapsType

                FROM dbo.DesignFloors DF

                INNER JOIN dbo.DesignRooms DR
                    ON DR.FloorID = DF.FloorID

                LEFT JOIN dbo.DesignRoomBathroomKitchenFittings BKF
                    ON BKF.DesignID = DF.DesignID
                    AND BKF.FloorID = DF.FloorID
                    AND BKF.RoomID = DR.RoomID

                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1)

                ORDER BY DF.FloorNumber, DR.RoomID;
            `);

        // ======================================
        // LOAD ELECTRICAL FITTINGS
        // ======================================

        const electricalResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    DF.FloorID,
                    DF.FloorNumber,
                    DR.RoomID,

                    EF.Lights,
                    EF.Fans,
                    EF.Switches,
                    EF.Sockets,
                    EF.ExhaustFans,
                    EF.LightType,
                    EF.LightWire,
                    EF.SocketWire

                FROM dbo.DesignFloors DF

                INNER JOIN dbo.DesignRooms DR
                    ON DR.FloorID = DF.FloorID

                LEFT JOIN dbo.DesignRoomElectricalFittings EF
                    ON EF.DesignID = DF.DesignID
                    AND EF.FloorID = DF.FloorID
                    AND EF.RoomID = DR.RoomID

                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1)

                ORDER BY DF.FloorNumber, DR.RoomID;
            `);

        // ======================================
        // AGGREGATE BOQ
        // ======================================

        const aggregate = new Map();

        const add = (
            floorId,
            floorNumber,
            category,
            material,
            quantity,
            unit
        ) => {
            const cleanMaterial =
                String(material || '').trim();

            if (
                !cleanMaterial ||
                !Number.isFinite(Number(quantity)) ||
                Number(quantity) <= 0
            ) {
                return;
            }

            const key = [
                floorId,
                category,
                cleanMaterial,
                unit
            ].join('|');

            const current = aggregate.get(key) || {
                floorId,
                floorNumber,
                category,
                material: cleanMaterial,
                quantity: 0,
                unit
            };

            current.quantity += Number(quantity);

            aggregate.set(key, current);
        };

        // ======================================
        // FLOORING, CEILING AND SKIRTING
        // ======================================

        for (const room of roomsResult.recordset) {
            const length = Number(room.Length);
            const width = Number(room.Width);

            if (!(length > 0 && width > 0)) {
                continue;
            }

            const area = length * width;
            const perimeter = 2 * (length + width);

            add(
                room.FloorID,
                room.FloorNumber,
                'Flooring',
                room.FlooringMaterial,
                area,
                'sq ft'
            );

            add(
                room.FloorID,
                room.FloorNumber,
                'Ceiling',
                room.CeilingType,
                area,
                'sq ft'
            );

            add(
                room.FloorID,
                room.FloorNumber,
                'Skirting',
                room.SkirtingMaterial,
                perimeter,
                'linear ft'
            );

            // Wall tile area is calculated from room perimeter.
            if (Number(room.WallTileHeight) > 0) {
                add(
                    room.FloorID,
                    room.FloorNumber,
                    'Wall Tiles',
                    room.WallTileMaterial,
                    perimeter * Number(room.WallTileHeight),
                    'sq ft'
                );
            }
        }

        // ======================================
        // WALL PAINT AND PLASTER
        // ======================================

        const paintWallGroups = new Map();
        const plasterWallGroups = new Map();

        for (const row of wallsResult.recordset) {
            const sharedLength = Number(row.SharedLength);

            const wallLength =
                sharedLength > 0
                    ? sharedLength
                    : Number(row.Length) || 0;

            // Wall paint: each room-side.
            if (row.WallPaint && row.RoomID != null) {
                const key = [
                    row.FloorID,
                    row.WallID,
                    row.RoomID,
                    row.WallPaint
                ].join('|');

                const current = paintWallGroups.get(key) || {
                    floorId: row.FloorID,
                    floorNumber: row.FloorNumber,
                    material: row.WallPaint,
                    length: wallLength,
                    height: Number(row.WallHeight) || 0,
                    openings: new Map()
                };

                if (row.OpeningID != null) {
                    current.openings.set(
                        row.OpeningID,
                        (Number(row.OpeningWidth) || 0) *
                        (Number(row.OpeningHeight) || 0)
                    );
                }

                paintWallGroups.set(key, current);
            }

            // Wall plaster: physical wall.
            if (row.PlasterRequired) {
                const key = `${row.FloorID}:${row.WallID}`;

                const current = plasterWallGroups.get(key) || {
                    floorId: row.FloorID,
                    floorNumber: row.FloorNumber,
                    length: Number(row.Length) || 0,
                    height: 0,
                    openings: new Map()
                };

                current.height = Math.max(
                    current.height,
                    Number(row.PlasterHeight) > 0
                        ? Number(row.PlasterHeight)
                        : Number(row.WallHeight) || 0
                );

                if (row.OpeningID != null) {
                    current.openings.set(
                        row.OpeningID,
                        (Number(row.OpeningWidth) || 0) *
                        (Number(row.OpeningHeight) || 0)
                    );
                }

                plasterWallGroups.set(key, current);
            }
        }

        for (const wall of paintWallGroups.values()) {
            if (!(wall.length > 0 && wall.height > 0)) {
                continue;
            }

            const openingArea = [
                ...wall.openings.values()
            ].reduce((total, area) => total + area, 0);

            const netArea = Math.max(
                0,
                wall.length * wall.height - openingArea
            );

            add(
                wall.floorId,
                wall.floorNumber,
                'Wall Paint',
                wall.material,
                netArea,
                'sq ft'
            );
        }

        for (const wall of plasterWallGroups.values()) {
            if (!(wall.length > 0 && wall.height > 0)) {
                continue;
            }

            const openingArea = [
                ...wall.openings.values()
            ].reduce((total, area) => total + area, 0);

            const netArea = Math.max(
                0,
                wall.length * wall.height - openingArea
            );

            add(
                wall.floorId,
                wall.floorNumber,
                'Plaster',
                'Plaster',
                netArea,
                'sq ft'
            );
        }

        // ======================================
        // DOORS AND WINDOWS
        // ======================================

        const openingGroups = new Map();

        for (const opening of openingsResult.recordset) {
            if (opening.OpeningID == null) {
                continue;
            }

            const current =
                openingGroups.get(opening.OpeningID) || {
                    floorId: opening.FloorID,
                    floorNumber: opening.FloorNumber,
                    openingType: opening.OpeningType,
                    width: Number(opening.Width) || 0,
                    height: Number(opening.Height) || 0,
                    doorMaterials: new Set(),
                    windowMaterials: new Set(),
                    doorPaints: new Set()
                };

            if (opening.DoorMaterial) {
                current.doorMaterials.add(opening.DoorMaterial);
            }

            if (opening.WindowMaterial) {
                current.windowMaterials.add(opening.WindowMaterial);
            }

            if (opening.DoorPaint) {
                current.doorPaints.add(opening.DoorPaint);
            }

            openingGroups.set(opening.OpeningID, current);
        }

        for (const opening of openingGroups.values()) {
            const type = String(
                opening.openingType || ''
            ).trim().toLowerCase();

            const isDoor = type === 'door';
            const isWindow = type === 'window';

            if (!isDoor && !isWindow) {
                continue;
            }

            const materials = isDoor
                ? opening.doorMaterials
                : opening.windowMaterials;

            const category = isDoor ? 'Doors' : 'Windows';

            for (const material of materials) {
                add(
                    opening.floorId,
                    opening.floorNumber,
                    category,
                    material,
                    1,
                    'pcs'
                );

                add(
                    opening.floorId,
                    opening.floorNumber,
                    `${category} Area`,
                    material,
                    opening.width * opening.height,
                    'sq ft'
                );
            }

            if (isDoor) {
                for (const paint of opening.doorPaints) {
                    add(
                        opening.floorId,
                        opening.floorNumber,
                        'Door Paint',
                        paint,
                        opening.width * opening.height * 2,
                        'sq ft'
                    );
                }
            }
        }

        // ======================================
        // BATHROOM AND KITCHEN FITTINGS
        // ======================================

        const fittingFields = [
            {
                quantityField: 'ToiletQuantity',
                typeField: 'ToiletType',
                category: 'Bathroom Fittings',
                defaultMaterial: 'Toilet'
            },
            {
                quantityField: 'WashBasinQuantity',
                typeField: 'WashBasinType',
                category: 'Bathroom Fittings',
                defaultMaterial: 'Wash Basin'
            },
            {
                quantityField: 'ShowerQuantity',
                typeField: 'ShowerType',
                category: 'Bathroom Fittings',
                defaultMaterial: 'Shower'
            },
            {
                quantityField: 'HandBidetQuantity',
                typeField: 'HandBidetType',
                category: 'Bathroom Fittings',
                defaultMaterial: 'Hand Bidet'
            },
            {
                quantityField: 'BathroomTapsQuantity',
                typeField: 'BathroomTapsType',
                category: 'Bathroom Fittings',
                defaultMaterial: 'Bathroom Tap'
            },
            {
                quantityField: 'KitchenSinkQuantity',
                typeField: 'KitchenSinkType',
                category: 'Kitchen Fittings',
                defaultMaterial: 'Kitchen Sink'
            },
            {
                quantityField: 'KitchenTapsQuantity',
                typeField: 'KitchenTapsType',
                category: 'Kitchen Fittings',
                defaultMaterial: 'Kitchen Tap'
            }
        ];

        for (const row of fittingsResult.recordset) {
            for (const field of fittingFields) {
                const quantity = Number(row[field.quantityField]) || 0;

                const selectedType = row[field.typeField];

                add(
                    row.FloorID,
                    row.FloorNumber,
                    field.category,
                    selectedType || field.defaultMaterial,
                    quantity,
                    'pcs'
                );
            }

            add(
                row.FloorID,
                row.FloorNumber,
                'Kitchen Platform',
                row.KitchenPlatformMaterial || 'Kitchen Platform',
                Number(row.KitchenPlatformLength) || 0,
                'linear ft'
            );

            const cabinetMaterial = row.CabinetMaterial
                ? `${row.CabinetMaterial}${row.CabinetFinish ? ` - ${row.CabinetFinish}` : ''}`
                : 'Cabinet';

            add(
                row.FloorID,
                row.FloorNumber,
                'Base Cabinets',
                cabinetMaterial,
                Number(row.CabinetBaseLength) || 0,
                'linear ft'
            );

            add(
                row.FloorID,
                row.FloorNumber,
                'Wall Cabinets',
                cabinetMaterial,
                Number(row.CabinetWallLength) || 0,
                'linear ft'
            );
        }

        // ======================================
        // ELECTRICAL FITTINGS
        // ======================================

        for (const row of electricalResult.recordset) {
            add(
                row.FloorID,
                row.FloorNumber,
                'Electrical Fittings',
                row.LightType || 'Lights',
                Number(row.Lights) || 0,
                'pcs'
            );

            add(
                row.FloorID,
                row.FloorNumber,
                'Electrical Fittings',
                'Fans',
                Number(row.Fans) || 0,
                'pcs'
            );

            add(
                row.FloorID,
                row.FloorNumber,
                'Electrical Fittings',
                'Switches',
                Number(row.Switches) || 0,
                'pcs'
            );

            add(
                row.FloorID,
                row.FloorNumber,
                'Electrical Fittings',
                'Sockets',
                Number(row.Sockets) || 0,
                'pcs'
            );

            add(
                row.FloorID,
                row.FloorNumber,
                'Electrical Fittings',
                'Exhaust Fans',
                Number(row.ExhaustFans) || 0,
                'pcs'
            );
        }

        // ======================================
        // PREPARE ITEMS
        // ======================================

        const items = [...aggregate.values()]
            .map(item => ({
                ...item,
                quantity: Number(item.quantity.toFixed(3))
            }))
            .filter(item => item.quantity > 0);

        // ======================================
        // SAVE BOQ IN A TRANSACTION
        // ======================================

        await transaction.begin();

        await new sql.Request(transaction)
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE FROM dbo.DesignFinishingBOQItems
                WHERE DesignID = @DesignID;
            `);

        for (const item of items) {
            await new sql.Request(transaction)
                .input('DesignID', sql.Int, designId)
                .input('FloorID', sql.Int, item.floorId)
                .input('MaterialName', sql.NVarChar(120), item.material)
                .input('WorkCategory', sql.NVarChar(60), item.category)
                .input('RequiredQuantity', sql.Decimal(14, 3), item.quantity)
                .input('Unit', sql.NVarChar(30), item.unit)
                .query(`
                    INSERT INTO dbo.DesignFinishingBOQItems (
                        DesignID,
                        FloorID,
                        MaterialName,
                        WorkCategory,
                        RequiredQuantity,
                        Unit
                    )
                    VALUES (
                        @DesignID,
                        @FloorID,
                        @MaterialName,
                        @WorkCategory,
                        @RequiredQuantity,
                        @Unit
                    );
                `);
        }

        await transaction.commit();

        // ======================================
        // RESPONSE
        // ======================================

        return res.status(200).json({
            success: true,
            designId,
            items,
            note:
                'Finishing quantities include room finishes, wall finishes, doors, windows, bathroom and kitchen fittings, cabinets and electrical fittings. Flooring, ceiling, wall paint, plaster and wall tiles are measured in square feet; skirting, platforms and cabinets are measured in linear feet; fittings are counted in pieces. Wire lengths are not calculated because the saved wire fields contain selections, not measured lengths. No material coverage, coats or wastage are applied.'
        });

    } catch (error) {
        try {
            if (transaction._aborted !== true) {
                await transaction.rollback();
            }
        } catch (rollbackError) {
            console.error('Finishing BOQ rollback error:', rollbackError);
        }

        console.error('Get finishing BOQ error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to calculate finishing BOQ.',
            error: error.message
        });
    }
};




const getFinishingPart2 = async (req, res) => {
    try {
        const designId = Number(req.params.designId);
        const floorNumber = Number(req.params.floorNumber);

        if (
            !Number.isInteger(designId) ||
            designId <= 0 ||
            ![0, 1].includes(floorNumber)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design or floor number.'
            });
        }

        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        const floor = await getDesignFloor(
            pool.request(),
            designId,
            floorNumber,
            architectId
        );

        if (!floor) {
            return res.status(404).json({
                success: false,
                message: 'Unpublished floor not found for this architect.'
            });
        }

        const result = await pool.request()
            .input('DesignID', sql.Int, designId)
            .input('FloorID', sql.Int, floor.FloorID)
            .query(`
                SELECT
                    DR.RoomID,
                    DR.RoomName,
                    DR.RoomType,
                    DR.Length,
                    DR.Width,

                    RF.CeilingType,

                    BKF.ToiletQuantity,
                    BKF.ToiletType,
                    BKF.WashBasinQuantity,
                    BKF.WashBasinType,
                    BKF.ShowerQuantity,
                    BKF.ShowerType,
                    BKF.HandBidetQuantity,
                    BKF.HandBidetType,
                    BKF.BathroomTapsQuantity,
                    BKF.BathroomTapsType,

                    BKF.KitchenSinkQuantity,
                    BKF.KitchenSinkType,
                    BKF.KitchenPlatformLength,
                    BKF.KitchenPlatformMaterial,
                    BKF.CabinetBaseLength,
                    BKF.CabinetWallLength,
                    BKF.CabinetMaterial,
                    BKF.CabinetFinish,
                    BKF.KitchenTapsQuantity,
                    BKF.KitchenTapsType,

                    EF.Lights,
                    EF.Fans,
                    EF.Switches,
                    EF.Sockets,
                    EF.ExhaustFans,
                    EF.LightType,
                    EF.LightWire,
                    EF.SocketWire

                FROM dbo.DesignRooms DR

                LEFT JOIN dbo.DesignRoomFinishing RF
                    ON RF.DesignID = @DesignID
                    AND RF.FloorID = @FloorID
                    AND RF.RoomID = DR.RoomID

                LEFT JOIN dbo.DesignRoomBathroomKitchenFittings BKF
                    ON BKF.DesignID = @DesignID
                    AND BKF.FloorID = @FloorID
                    AND BKF.RoomID = DR.RoomID

                LEFT JOIN dbo.DesignRoomElectricalFittings EF
                    ON EF.DesignID = @DesignID
                    AND EF.FloorID = @FloorID
                    AND EF.RoomID = DR.RoomID

                WHERE DR.FloorID = @FloorID

                ORDER BY DR.RoomID;
            `);

        return res.status(200).json({
            success: true,
            designId,
            floorId: floor.FloorID,
            floorNumber,
            floorName: floor.FloorName,
            rooms: result.recordset
        });

    } catch (error) {
        console.error('Get finishing part 2 error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to load second part of finishing details.'
        });
    }
};


const saveFinishingPart2 = async (req, res) => {
    try {
        const designId = Number(req.params.designId);
        const floorNumber = Number(req.params.floorNumber);
        const { rooms } = req.body;

        // ======================================
        // BASIC VALIDATION
        // ======================================

        if (
            !Number.isInteger(designId) ||
            designId <= 0 ||
            ![0, 1].includes(floorNumber)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design or floor number.'
            });
        }

        if (!Array.isArray(rooms)) {
            return res.status(400).json({
                success: false,
                message: 'Room finishing data is required.'
            });
        }

        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        const floor = await getDesignFloor(
            pool.request(),
            designId,
            floorNumber,
            architectId
        );

        if (!floor) {
            return res.status(404).json({
                success: false,
                message: 'Unpublished floor not found for this architect.'
            });
        }

        // ======================================
        // VALIDATE ALL ROOM IDS
        // ======================================

        const roomIds = rooms.map(room => Number(room.roomId));

        if (
            roomIds.some(id => !Number.isInteger(id) || id <= 0) ||
            new Set(roomIds).size !== roomIds.length
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid or duplicate room IDs.'
            });
        }

        const ownedRooms = await pool.request()
            .input('FloorID', sql.Int, floor.FloorID)
            .query(`
                SELECT RoomID
                FROM dbo.DesignRooms
                WHERE FloorID = @FloorID;
            `);

        const allowedIds = new Set(
            ownedRooms.recordset.map(room => room.RoomID)
        );

        if (
            roomIds.length !== allowedIds.size ||
            roomIds.some(id => !allowedIds.has(id))
        ) {
            return res.status(400).json({
                success: false,
                message: 'Submit all rooms belonging to this floor.'
            });
        }

        // ======================================
        // VALIDATION HELPERS
        // ======================================

        const textValue = (value, maxLength, fieldName) => {
            if (value == null || value === '') {
                return null;
            }

            if (typeof value !== 'string') {
                throw new Error(`${fieldName} must be text.`);
            }

            const cleaned = value.trim();

            if (cleaned.length > maxLength) {
                throw new Error(
                    `${fieldName} cannot exceed ${maxLength} characters.`
                );
            }

            return cleaned || null;
        };

        const integerValue = (value, fieldName) => {
            if (value == null || value === '') {
                return null;
            }

            const number = Number(value);

            if (
                !Number.isInteger(number) ||
                number < 0
            ) {
                throw new Error(
                    `${fieldName} must be a non-negative whole number.`
                );
            }

            return number;
        };

        const decimalValue = (value, fieldName) => {
            if (value == null || value === '') {
                return null;
            }

            const number = Number(value);

            if (
                !Number.isFinite(number) ||
                number < 0
            ) {
                throw new Error(
                    `${fieldName} must be a valid non-negative number.`
                );
            }

            // SQL DECIMAL(8,2) supports at most 6 digits
            // before the decimal point.
            if (number >= 1000000) {
                throw new Error(
                    `${fieldName} exceeds the allowed database range.`
                );
            }

            return number;
        };

        // ======================================
        // SAVE EACH ROOM
        // No transactions.
        // ======================================

        for (const room of rooms) {
            const roomId = Number(room.roomId);

            // ==================================
            // BATHROOM AND KITCHEN DATA
            // ==================================

            const fitting = {
                toiletQuantity: integerValue(
                    room.toiletQuantity,
                    'Toilet quantity'
                ),
                toiletType: textValue(
                    room.toiletType,
                    200,
                    'Toilet type'
                ),

                washBasinQuantity: integerValue(
                    room.washBasinQuantity,
                    'Wash-basin quantity'
                ),
                washBasinType: textValue(
                    room.washBasinType,
                    200,
                    'Wash-basin type'
                ),

                showerQuantity: integerValue(
                    room.showerQuantity,
                    'Shower quantity'
                ),
                showerType: textValue(
                    room.showerType,
                    200,
                    'Shower type'
                ),

                handBidetQuantity: integerValue(
                    room.handBidetQuantity,
                    'Hand bidet quantity'
                ),
                handBidetType: textValue(
                    room.handBidetType,
                    200,
                    'Hand bidet type'
                ),

                bathroomTapsQuantity: integerValue(
                    room.bathroomTapsQuantity,
                    'Bathroom taps quantity'
                ),
                bathroomTapsType: textValue(
                    room.bathroomTapsType,
                    200,
                    'Bathroom taps type'
                ),

                kitchenSinkQuantity: integerValue(
                    room.kitchenSinkQuantity,
                    'Kitchen sink quantity'
                ),
                kitchenSinkType: textValue(
                    room.kitchenSinkType,
                    200,
                    'Kitchen sink type'
                ),

                kitchenPlatformLength: decimalValue(
                    room.kitchenPlatformLength,
                    'Kitchen platform length'
                ),
                kitchenPlatformMaterial: textValue(
                    room.kitchenPlatformMaterial,
                    160,
                    'Kitchen platform material'
                ),

                cabinetBaseLength: decimalValue(
                    room.cabinetBaseLength,
                    'Cabinet base length'
                ),
                cabinetWallLength: decimalValue(
                    room.cabinetWallLength,
                    'Cabinet wall length'
                ),
                cabinetMaterial: textValue(
                    room.cabinetMaterial,
                    160,
                    'Cabinet material'
                ),
                cabinetFinish: textValue(
                    room.cabinetFinish,
                    160,
                    'Cabinet finish'
                ),

                kitchenTapsQuantity: integerValue(
                    room.kitchenTapsQuantity,
                    'Kitchen taps quantity'
                ),
                kitchenTapsType: textValue(
                    room.kitchenTapsType,
                    200,
                    'Kitchen taps type'
                )
            };

            // ==================================
            // ELECTRICAL DATA
            // ==================================

            const electrical = {
                lights: integerValue(room.lights, 'Lights'),
                fans: integerValue(room.fans, 'Fans'),
                switches: integerValue(room.switches, 'Switches'),
                sockets: integerValue(room.sockets, 'Sockets'),
                exhaustFans: integerValue(
                    room.exhaustFans,
                    'Exhaust fans'
                ),

                lightType: textValue(
                    room.lightType,
                    160,
                    'Light type'
                ),
                lightWire: textValue(
                    room.lightWire,
                    160,
                    'Light wire'
                ),
                socketWire: textValue(
                    room.socketWire,
                    160,
                    'Socket wire'
                )
            };

            const ceilingType = textValue(
                room.ceilingType,
                100,
                'Ceiling type'
            );

            // ==================================
            // SAVE BATHROOM / KITCHEN FITTINGS
            // ==================================

            const existingFitting = await pool.request()
                .input('DesignID', sql.Int, designId)
                .input('FloorID', sql.Int, floor.FloorID)
                .input('RoomID', sql.Int, roomId)
                .query(`
                    SELECT FittingID
                    FROM dbo.DesignRoomBathroomKitchenFittings
                    WHERE DesignID = @DesignID
                      AND FloorID = @FloorID
                      AND RoomID = @RoomID;
                `);

            const fittingRequest = pool.request()
                .input('DesignID', sql.Int, designId)
                .input('FloorID', sql.Int, floor.FloorID)
                .input('RoomID', sql.Int, roomId)

                .input('ToiletQuantity', sql.Int, fitting.toiletQuantity)
                .input('ToiletType', sql.NVarChar(200), fitting.toiletType)

                .input('WashBasinQuantity', sql.Int, fitting.washBasinQuantity)
                .input('WashBasinType', sql.NVarChar(200), fitting.washBasinType)

                .input('ShowerQuantity', sql.Int, fitting.showerQuantity)
                .input('ShowerType', sql.NVarChar(200), fitting.showerType)

                .input('HandBidetQuantity', sql.Int, fitting.handBidetQuantity)
                .input('HandBidetType', sql.NVarChar(200), fitting.handBidetType)

                .input('BathroomTapsQuantity', sql.Int, fitting.bathroomTapsQuantity)
                .input('BathroomTapsType', sql.NVarChar(200), fitting.bathroomTapsType)

                .input('KitchenSinkQuantity', sql.Int, fitting.kitchenSinkQuantity)
                .input('KitchenSinkType', sql.NVarChar(200), fitting.kitchenSinkType)

                .input('KitchenPlatformLength', sql.Decimal(8, 2), fitting.kitchenPlatformLength)
                .input('KitchenPlatformMaterial', sql.NVarChar(160), fitting.kitchenPlatformMaterial)

                .input('CabinetBaseLength', sql.Decimal(8, 2), fitting.cabinetBaseLength)
                .input('CabinetWallLength', sql.Decimal(8, 2), fitting.cabinetWallLength)
                .input('CabinetMaterial', sql.NVarChar(160), fitting.cabinetMaterial)
                .input('CabinetFinish', sql.NVarChar(160), fitting.cabinetFinish)

                .input('KitchenTapsQuantity', sql.Int, fitting.kitchenTapsQuantity)
                .input('KitchenTapsType', sql.NVarChar(200), fitting.kitchenTapsType);

            if (existingFitting.recordset.length > 0) {
                await fittingRequest
                    .input(
                        'FittingID',
                        sql.Int,
                        existingFitting.recordset[0].FittingID
                    )
                    .query(`
                        UPDATE dbo.DesignRoomBathroomKitchenFittings
                        SET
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
                            UpdatedAt = SYSUTCDATETIME()
                        WHERE FittingID = @FittingID;
                    `);
            } else {
                await fittingRequest.query(`
                    INSERT INTO dbo.DesignRoomBathroomKitchenFittings (
                        DesignID,
                        FloorID,
                        RoomID,
                        ToiletQuantity,
                        ToiletType,
                        WashBasinQuantity,
                        WashBasinType,
                        ShowerQuantity,
                        ShowerType,
                        HandBidetQuantity,
                        HandBidetType,
                        BathroomTapsQuantity,
                        BathroomTapsType,
                        KitchenSinkQuantity,
                        KitchenSinkType,
                        KitchenPlatformLength,
                        KitchenPlatformMaterial,
                        CabinetBaseLength,
                        CabinetWallLength,
                        CabinetMaterial,
                        CabinetFinish,
                        KitchenTapsQuantity,
                        KitchenTapsType
                    )
                    VALUES (
                        @DesignID,
                        @FloorID,
                        @RoomID,
                        @ToiletQuantity,
                        @ToiletType,
                        @WashBasinQuantity,
                        @WashBasinType,
                        @ShowerQuantity,
                        @ShowerType,
                        @HandBidetQuantity,
                        @HandBidetType,
                        @BathroomTapsQuantity,
                        @BathroomTapsType,
                        @KitchenSinkQuantity,
                        @KitchenSinkType,
                        @KitchenPlatformLength,
                        @KitchenPlatformMaterial,
                        @CabinetBaseLength,
                        @CabinetWallLength,
                        @CabinetMaterial,
                        @CabinetFinish,
                        @KitchenTapsQuantity,
                        @KitchenTapsType
                    );
                `);
            }

            // ==================================
            // SAVE ELECTRICAL FITTINGS
            // ==================================

            const existingElectrical = await pool.request()
                .input('DesignID', sql.Int, designId)
                .input('FloorID', sql.Int, floor.FloorID)
                .input('RoomID', sql.Int, roomId)
                .query(`
                    SELECT ElectricalID
                    FROM dbo.DesignRoomElectricalFittings
                    WHERE DesignID = @DesignID
                      AND FloorID = @FloorID
                      AND RoomID = @RoomID;
                `);

            const electricalRequest = pool.request()
                .input('DesignID', sql.Int, designId)
                .input('FloorID', sql.Int, floor.FloorID)
                .input('RoomID', sql.Int, roomId)

                .input('Lights', sql.Int, electrical.lights)
                .input('Fans', sql.Int, electrical.fans)
                .input('Switches', sql.Int, electrical.switches)
                .input('Sockets', sql.Int, electrical.sockets)
                .input('ExhaustFans', sql.Int, electrical.exhaustFans)

                .input('LightType', sql.NVarChar(160), electrical.lightType)
                .input('LightWire', sql.NVarChar(160), electrical.lightWire)
                .input('SocketWire', sql.NVarChar(160), electrical.socketWire);

            if (existingElectrical.recordset.length > 0) {
                await electricalRequest
                    .input(
                        'ElectricalID',
                        sql.Int,
                        existingElectrical.recordset[0].ElectricalID
                    )
                    .query(`
                        UPDATE dbo.DesignRoomElectricalFittings
                        SET
                            Lights = @Lights,
                            Fans = @Fans,
                            Switches = @Switches,
                            Sockets = @Sockets,
                            ExhaustFans = @ExhaustFans,
                            LightType = @LightType,
                            LightWire = @LightWire,
                            SocketWire = @SocketWire,
                            UpdatedAt = SYSUTCDATETIME()
                        WHERE ElectricalID = @ElectricalID;
                    `);
            } else {
                await electricalRequest.query(`
                    INSERT INTO dbo.DesignRoomElectricalFittings (
                        DesignID,
                        FloorID,
                        RoomID,
                        Lights,
                        Fans,
                        Switches,
                        Sockets,
                        ExhaustFans,
                        LightType,
                        LightWire,
                        SocketWire
                    )
                    VALUES (
                        @DesignID,
                        @FloorID,
                        @RoomID,
                        @Lights,
                        @Fans,
                        @Switches,
                        @Sockets,
                        @ExhaustFans,
                        @LightType,
                        @LightWire,
                        @SocketWire
                    );
                `);
            }

            // ==================================
            // SAVE CEILING TYPE
            // Preserve all Part 1 columns.
            // ==================================

            const existingFinishing = await pool.request()
                .input('DesignID', sql.Int, designId)
                .input('FloorID', sql.Int, floor.FloorID)
                .input('RoomID', sql.Int, roomId)
                .query(`
                    SELECT RoomFinishingID
                    FROM dbo.DesignRoomFinishing
                    WHERE DesignID = @DesignID
                      AND FloorID = @FloorID
                      AND RoomID = @RoomID;
                `);

            if (existingFinishing.recordset.length > 0) {
                await pool.request()
                    .input('DesignID', sql.Int, designId)
                    .input('FloorID', sql.Int, floor.FloorID)
                    .input('RoomID', sql.Int, roomId)
                    .input('CeilingType', sql.NVarChar(100), ceilingType)
                    .query(`
                        UPDATE dbo.DesignRoomFinishing
                        SET
                            CeilingType = @CeilingType,
                            UpdatedAt = SYSUTCDATETIME()
                        WHERE DesignID = @DesignID
                          AND FloorID = @FloorID
                          AND RoomID = @RoomID;
                    `);
            } else {
                await pool.request()
                    .input('DesignID', sql.Int, designId)
                    .input('FloorID', sql.Int, floor.FloorID)
                    .input('RoomID', sql.Int, roomId)
                    .input('CeilingType', sql.NVarChar(100), ceilingType)
                    .query(`
                        INSERT INTO dbo.DesignRoomFinishing (
                            DesignID,
                            FloorID,
                            RoomID,
                            PlasterRequired,
                            CeilingType,
                            CreatedAt
                        )
                        VALUES (
                            @DesignID,
                            @FloorID,
                            @RoomID,
                            0,
                            @CeilingType,
                            SYSUTCDATETIME()
                        );
                    `);
            }
        }

        return res.status(200).json({
            success: true,
            message: 'Second part of floor finishing saved successfully.',
            designId,
            floorId: floor.FloorID,
            floorNumber,
            roomCount: rooms.length
        });

    } catch (error) {
        console.error('Save finishing part 2 error:', error);

        if (
            /must be text|cannot exceed|must be a valid|must be a non-negative|exceeds the allowed database range/.test(
                error.message
            )
        ) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to save second part of finishing details.',
            error: error.message
        });
    }
};


// ==========================================
// EXPORT CONTROLLER FUNCTIONS
// ==========================================

module.exports = {
    getFloorFinishing,
    saveFloorFinishing,
    getFinishingBOQ,
    getFinishingPart2,
    saveFinishingPart2
};
