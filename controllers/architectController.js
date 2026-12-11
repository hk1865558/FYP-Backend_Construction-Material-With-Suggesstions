
const { sql, poolPromise } = require('../config/db');

// Get the logged-in architect's profile
const getArchitectProfile = async (req, res) => {
    try {
        const pool = await poolPromise;

        const result = await pool.request()
            .input('UserID', sql.Int, req.user.userId)
            .query(`
                SELECT
                    u.UserID,
                    u.FullName,
                    u.Email,
                    u.Phone,
                    ap.ArchitectID,
                    ap.Qualification,
                    ap.OfficeAddress
                FROM Users u
                INNER JOIN ArchitectProfiles ap
                    ON u.UserID = ap.UserID
                WHERE u.UserID = @UserID
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Architect profile retrieved successfully.',
            profile: result.recordset[0]
        });

    } catch (error) {
        console.error('Get architect profile error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve architect profile.'
        });
    }
};


// Add or update the logged-in architect's profile

const saveArchitectProfile = async (req, res) => {
    try {
        const { qualification, officeAddress } = req.body;

        if (
            (qualification !== undefined &&
                qualification !== null &&
                typeof qualification !== 'string') ||
            (officeAddress !== undefined &&
                officeAddress !== null &&
                typeof officeAddress !== 'string')
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid profile information.'
            });
        }

        if (
            (qualification && qualification.length > 300) ||
            (officeAddress && officeAddress.length > 600)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Qualification or office address exceeds the allowed length.'
            });
        }

        const pool = await poolPromise;

        const existingResult = await pool.request()
            .input('UserID', sql.Int, req.user.userId)
            .query(`
                SELECT
                    ArchitectID,
                    Qualification,
                    OfficeAddress
                FROM ArchitectProfiles
                WHERE UserID = @UserID
            `);

        const existing = existingResult.recordset[0];

        // Preserve fields that were not included in the request.
        const qualificationValue =
            qualification === undefined
                ? existing?.Qualification ?? null
                : qualification === null
                    ? null
                    : qualification.trim() || null;

        const addressValue =
            officeAddress === undefined
                ? existing?.OfficeAddress ?? null
                : officeAddress === null
                    ? null
                    : officeAddress.trim() || null;

        if (existing) {
            await pool.request()
                .input('Qualification', sql.NVarChar(300), qualificationValue)
                .input('OfficeAddress', sql.NVarChar(600), addressValue)
                .input('ArchitectID', sql.Int, existing.ArchitectID)
                .query(`
                    UPDATE ArchitectProfiles
                    SET
                        Qualification = @Qualification,
                        OfficeAddress = @OfficeAddress
                    WHERE ArchitectID = @ArchitectID
                `);
        } else {
            // Confirm that the user exists before creating the profile.
            const userResult = await pool.request()
                .input('UserID', sql.Int, req.user.userId)
                .query(`
                    SELECT UserID
                    FROM Users
                    WHERE UserID = @UserID
                `);

            if (userResult.recordset.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'User does not exist.'
                });
            }

            await pool.request()
                .input('UserID', sql.Int, req.user.userId)
                .input('Qualification', sql.NVarChar(300), qualificationValue)
                .input('OfficeAddress', sql.NVarChar(600), addressValue)
                .query(`
                    INSERT INTO ArchitectProfiles
                        (UserID, Qualification, OfficeAddress)
                    VALUES
                        (@UserID, @Qualification, @OfficeAddress)
                `);
        }

        return res.status(200).json({
            success: true,
            message: 'Architect profile saved successfully.'
        });

    } catch (error) {
        console.error('Save architect profile error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to save architect profile.'
        });
    }
};


// Get the ArchitectID of the currently logged-in architect
const getArchitectId = async (userId) => {
    const pool = await poolPromise;

    const result = await pool.request()
        .input('UserID', sql.Int, userId)
        .query(`
            SELECT ArchitectID
            FROM ArchitectProfiles
            WHERE UserID = @UserID
        `);

    return result.recordset[0]?.ArchitectID || null;
};


// Create a new house design
const addHouseDesign = async (req, res) => {
    try {
        const { dimensionId, designName, description } = req.body;

        const parsedDimensionId = Number(dimensionId);
        const trimmedName =
            typeof designName === 'string' ? designName.trim() : '';

        if (
            !Number.isInteger(parsedDimensionId) ||
            parsedDimensionId <= 0 ||
            !trimmedName
        ) {
            return res.status(400).json({
                success: false,
                message: 'Plot dimension and design name are required.'
            });
        }

        if (
            trimmedName.length > 150 ||
            (description != null &&
                (typeof description !== 'string' || description.length > 500))
        ) {
            return res.status(400).json({
                success: false,
                message: 'Design name or description exceeds the allowed length.'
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

        const dimensionResult = await pool.request()
            .input('DimensionID', sql.Int, parsedDimensionId)
            .query(`
                SELECT DimensionID
                FROM PlotDimensions
                WHERE DimensionID = @DimensionID
            `);

        if (dimensionResult.recordset.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Selected plot dimension does not exist.'
            });
        }

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('DimensionID', sql.Int, parsedDimensionId)
            .input('DesignName', sql.NVarChar(150), trimmedName)
            .input(
                'Description',
                sql.NVarChar(500),
                description?.trim() || null
            )
            .query(`
                INSERT INTO HouseDesigns
                    (ArchitectID, DimensionID, DesignName, Description)
                OUTPUT
                    INSERTED.DesignID
                VALUES
                    (@ArchitectID, @DimensionID, @DesignName, @Description)
            `);

        return res.status(201).json({
            success: true,
            message: 'House design created successfully.',
            design: {
                DesignID: result.recordset[0].DesignID,
                Message: 'House design created successfully.'
            }
        });

    } catch (error) {
        console.error('Add house design error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to create house design.'
        });
    }
};


// Update an existing unpublished house design
const updateHouseDesign = async (req, res) => {
    try {
        const designId = Number(req.params.designId);
        const { dimensionId, designName, description } = req.body;

        const parsedDimensionId = Number(dimensionId);
        const trimmedName =
            typeof designName === 'string' ? designName.trim() : '';

        if (
            !Number.isInteger(designId) ||
            designId <= 0 ||
            !Number.isInteger(parsedDimensionId) ||
            parsedDimensionId <= 0 ||
            !trimmedName
        ) {
            return res.status(400).json({
                success: false,
                message: 'Valid design ID, plot dimension and design name are required.'
            });
        }

        if (
            trimmedName.length > 150 ||
            (description != null &&
                (typeof description !== 'string' || description.length > 500))
        ) {
            return res.status(400).json({
                success: false,
                message: 'Design name or description exceeds the allowed length.'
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

        const designResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DesignID, IsPublished
                FROM HouseDesigns
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID
            `);

        if (designResult.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Design not found for this architect.'
            });
        }

        if (designResult.recordset[0].IsPublished) {
            return res.status(400).json({
                success: false,
                message: 'Published designs cannot be edited.'
            });
        }

        const dimensionResult = await pool.request()
            .input('DimensionID', sql.Int, parsedDimensionId)
            .query(`
                SELECT DimensionID
                FROM PlotDimensions
                WHERE DimensionID = @DimensionID
            `);

        if (dimensionResult.recordset.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Selected plot dimension does not exist.'
            });
        }

        await pool.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .input('DimensionID', sql.Int, parsedDimensionId)
            .input('DesignName', sql.NVarChar(150), trimmedName)
            .input(
                'Description',
                sql.NVarChar(500),
                description?.trim() || null
            )
            .query(`
                UPDATE HouseDesigns
                SET
                    DimensionID = @DimensionID,
                    DesignName = @DesignName,
                    Description = @Description
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID
                  AND IsPublished = 0
            `);

        return res.status(200).json({
            success: true,
            message: 'House design updated successfully.'
        });

    } catch (error) {
        console.error('Update house design error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to update house design.'
        });
    }
};


// Get all designs belonging to the logged-in architect
const getArchitectDesigns = async (req, res) => {
    try {
        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    HD.DesignID,
                    HD.DesignName,
                    HD.Description,
                    HD.DimensionID,
                    PS.PlotName,
                    PS.AreaSqFt,
                    PD.Length,
                    PD.Width,
                    HD.IsPublished,
                    HD.CreatedAt,

                    (
                        SELECT COUNT(*)
                        FROM DesignFloors DF
                        WHERE DF.DesignID = HD.DesignID
                    ) AS TotalFloors,

                    (
                        SELECT COUNT(*)
                        FROM DesignFiles DFI
                        WHERE DFI.DesignID = HD.DesignID
                    ) AS TotalFiles

                FROM HouseDesigns HD

                INNER JOIN PlotDimensions PD
                    ON HD.DimensionID = PD.DimensionID

                INNER JOIN PlotSizes PS
                    ON PD.PlotSizeID = PS.PlotSizeID

                WHERE HD.ArchitectID = @ArchitectID

                ORDER BY HD.CreatedAt DESC
            `);

        return res.status(200).json({
            success: true,
            message: 'Architect designs retrieved successfully.',
            totalDesigns: result.recordset.length,
            designs: result.recordset
        });

    } catch (error) {
        console.error('Get architect designs error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve architect designs.'
        });
    }
};



// Get complete details of one house design

const getDesignDetails = async (req, res) => {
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

        // 1. Verify design ownership and retrieve design information.
        const designResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    HD.DesignID,
                    HD.DesignName,
                    HD.Description,
                    HD.IsPublished,
                    HD.CreatedAt,
                    PS.PlotName,
                    PS.AreaSqFt,
                    PD.Length,
                    PD.Width
                FROM dbo.HouseDesigns HD
                INNER JOIN dbo.PlotDimensions PD
                    ON HD.DimensionID = PD.DimensionID
                INNER JOIN dbo.PlotSizes PS
                    ON PD.PlotSizeID = PS.PlotSizeID
                WHERE HD.DesignID = @DesignID
                  AND HD.ArchitectID = @ArchitectID
            `);

        const design = designResult.recordset[0] || null;

        if (!design) {
            return res.status(404).json({
                success: false,
                message: 'House design not found for this architect.'
            });
        }

        // 2. Floors belonging to this design.
        const floorsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT *
                FROM dbo.DesignFloors
                WHERE DesignID = @DesignID
                ORDER BY FloorNumber
            `);

        // 3. Rooms belonging to both floors of this design.
        const roomsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT DR.*
                FROM dbo.DesignRooms DR
                INNER JOIN dbo.DesignFloors DF
                    ON DR.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
                ORDER BY DF.FloorNumber, DR.RoomID
            `);

        // 4. Walls belonging to both floors of this design.
        const wallsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT DW.*
                FROM dbo.DesignWalls DW
                INNER JOIN dbo.DesignFloors DF
                    ON DW.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
                ORDER BY DF.FloorNumber, DW.WallID
            `);

        // 5. Room-wall relationships.
        // Legacy SharedLength and IsOpen are retained for compatibility.
        const roomWallsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    DRW.RoomID,
                    DRW.WallID,
                    DRW.WallCode,
                    DRW.SharedLength,
                    DRW.IsOpen,
                    DR.RoomName,
                    DW.WallName,
                    DF.FloorNumber
                FROM dbo.DesignRoomWalls DRW
                INNER JOIN dbo.DesignRooms DR
                    ON DR.RoomID = DRW.RoomID
                INNER JOIN dbo.DesignWalls DW
                    ON DW.WallID = DRW.WallID
                INNER JOIN dbo.DesignFloors DF
                    ON DF.FloorID = DR.FloorID
                WHERE DF.DesignID = @DesignID
                ORDER BY DF.FloorNumber, DRW.RoomID, DRW.WallID
            `);

        // 6. Individual shared-wall connections.
        // This is the primary source for per-connection settings.
        const sharedWallConnectionsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    C.ConnectionID,

                    C.Room1ID,
                    C.Wall1ID,
                    C.Room1SharedLength,
                    C.Room1IsOpen,

                    C.Room2ID,
                    C.Wall2ID,
                    C.Room2SharedLength,
                    C.Room2IsOpen,

                    R1.RoomName AS Room1Name,
                    R2.RoomName AS Room2Name,

                    W1.WallName AS Wall1Name,
                    W2.WallName AS Wall2Name,

                    DF1.FloorNumber AS Room1FloorNumber,
                    DF2.FloorNumber AS Room2FloorNumber

                FROM dbo.DesignSharedWallConnections C

                INNER JOIN dbo.DesignRooms R1
                    ON R1.RoomID = C.Room1ID

                INNER JOIN dbo.DesignRooms R2
                    ON R2.RoomID = C.Room2ID

                INNER JOIN dbo.DesignWalls W1
                    ON W1.WallID = C.Wall1ID

                INNER JOIN dbo.DesignWalls W2
                    ON W2.WallID = C.Wall2ID

                INNER JOIN dbo.DesignFloors DF1
                    ON DF1.FloorID = R1.FloorID

                INNER JOIN dbo.DesignFloors DF2
                    ON DF2.FloorID = R2.FloorID

                WHERE DF1.DesignID = @DesignID
                  AND DF2.DesignID = @DesignID
                  AND W1.FloorID = R1.FloorID
                  AND W2.FloorID = R2.FloorID

                ORDER BY C.ConnectionID
            `);

        // 7. Every door and window belonging to this design.
        const openingsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    DO.*,
                    DW.WallName,
                    DF.FloorNumber
                FROM dbo.DesignOpenings DO
                INNER JOIN dbo.DesignWalls DW
                    ON DO.WallID = DW.WallID
                INNER JOIN dbo.DesignFloors DF
                    ON DW.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
                ORDER BY
                    DF.FloorNumber,
                    DO.WallID,
                    DO.Position,
                    DO.OpeningID
            `);

        // 8. Pillars linked to a room or a wall on either floor.
        const pillarsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    DP.*,
                    DR.RoomName,
                    DW.WallName,
                    DF.FloorNumber
                FROM dbo.DesignPillars DP
                LEFT JOIN dbo.DesignRooms DR
                    ON DP.RoomID = DR.RoomID
                LEFT JOIN dbo.DesignWalls DW
                    ON DP.WallID = DW.WallID
                INNER JOIN dbo.DesignFloors DF
                    ON DF.FloorID = COALESCE(DR.FloorID, DW.FloorID)
                WHERE DF.DesignID = @DesignID
                ORDER BY DF.FloorNumber, DP.PillarID
            `);

        // 9. Beams attached to walls belonging to this design.
        const beamsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    DB.*,
                    DW.WallName,
                    DF.FloorNumber
                FROM dbo.DesignBeams DB
                INNER JOIN dbo.DesignWalls DW
                    ON DB.WallID = DW.WallID
                INNER JOIN dbo.DesignFloors DF
                    ON DW.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
                ORDER BY DF.FloorNumber, DB.WallID, DB.BeamID
            `);

        // 10. Staircases belonging to this design.
        const staircasesResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    DS.*,
                    DF.FloorNumber
                FROM dbo.DesignStaircases DS
                INNER JOIN dbo.DesignFloors DF
                    ON DS.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
                ORDER BY DF.FloorNumber, DS.StaircaseID
            `);

        // 11. Flights belonging to the staircases above.
        const stairFlightsResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    DSF.*,
                    DS.FloorID,
                    DF.FloorNumber
                FROM dbo.DesignStairFlights DSF
                INNER JOIN dbo.DesignStaircases DS
                    ON DSF.StaircaseID = DS.StaircaseID
                INNER JOIN dbo.DesignFloors DF
                    ON DS.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
                ORDER BY
                    DF.FloorNumber,
                    DSF.StaircaseID,
                    DSF.FlightNumber
            `);

        // 12. Uploaded files belonging to this design.
        const filesResult = await pool.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    FileID,
                    DesignID,
                    FileName,
                    FileType,
                    FilePurpose,
                    FloorNumber,
                    UploadedAt,
                    DATALENGTH(FileData) AS FileSizeBytes
                FROM dbo.DesignFiles
                WHERE DesignID = @DesignID
                ORDER BY FileID ASC
            `);

        const files = filesResult.recordset.map(file => ({
            ...file,
            FileUrl: `/api/architect/files/${file.FileID}/download?inline=true`
        }));

        return res.status(200).json({
            success: true,
            message: 'House design details retrieved successfully.',

            design,
            floors: floorsResult.recordset,
            rooms: roomsResult.recordset,
            walls: wallsResult.recordset,

            // Legacy room-wall data.
            roomWalls: roomWallsResult.recordset,

            // New individual shared-wall connection data.
            sharedWallConnections: sharedWallConnectionsResult.recordset,

            openings: openingsResult.recordset,
            pillars: pillarsResult.recordset,
            beams: beamsResult.recordset,
            staircases: staircasesResult.recordset,
            stairFlights: stairFlightsResult.recordset,
            files
        });

    } catch (error) {
        console.error('Get design details error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve design details.'
        });
    }
};


// Publish a house design
const publishHouseDesign = async (req, res) => {
    let transaction;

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
        transaction = new sql.Transaction(pool);

        await transaction.begin();

        // Lock the design while validating and publishing it.
        const designResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT IsPublished
                FROM HouseDesigns WITH (UPDLOCK, HOLDLOCK)
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID
            `);

        if (designResult.recordset.length === 0) {
            throw new Error('Design not found for this architect.');
        }

        if (designResult.recordset[0].IsPublished) {
            throw new Error('This design is already published.');
        }

        // Exactly two floors must exist.
        const floorCountResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT COUNT(*) AS FloorCount
                FROM DesignFloors
                WHERE DesignID = @DesignID
            `);

        if (floorCountResult.recordset[0].FloorCount !== 2) {
            throw new Error('A design must contain exactly two floors.');
        }

        // Both Ground Floor (0) and First Floor (1) are required.
        const requiredFloorsResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    SUM(CASE WHEN FloorNumber = 0 THEN 1 ELSE 0 END) AS GroundFloor,
                    SUM(CASE WHEN FloorNumber = 1 THEN 1 ELSE 0 END) AS FirstFloor
                FROM DesignFloors
                WHERE DesignID = @DesignID
            `);

        const floors = requiredFloorsResult.recordset[0];

        if (!floors.GroundFloor || !floors.FirstFloor) {
            throw new Error(
                'Both ground floor (0) and first floor (1) are required.'
            );
        }

        // Every floor must contain at least one room.
        const roomsResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT DF.FloorID
                FROM DesignFloors DF
                WHERE DF.DesignID = @DesignID
                  AND NOT EXISTS (
                      SELECT 1
                      FROM DesignRooms DR
                      WHERE DR.FloorID = DF.FloorID
                  )
            `);

        if (roomsResult.recordset.length > 0) {
            throw new Error(
                'Every floor must contain at least one room.'
            );
        }

        // Every floor must contain at least one wall.
        const wallsResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT DF.FloorID
                FROM DesignFloors DF
                WHERE DF.DesignID = @DesignID
                  AND NOT EXISTS (
                      SELECT 1
                      FROM DesignWalls DW
                      WHERE DW.FloorID = DF.FloorID
                  )
            `);

        if (wallsResult.recordset.length > 0) {
            throw new Error(
                'Every floor must contain at least one wall.'
            );
        }

        // At least one design file must be uploaded.
        const filesResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT COUNT(*) AS FileCount
                FROM DesignFiles
                WHERE DesignID = @DesignID
            `);

        if (filesResult.recordset[0].FileCount === 0) {
            throw new Error(
                'Upload at least one design file before publishing.'
            );
        }

        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                UPDATE HouseDesigns
                SET IsPublished = 1
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID
            `);

        await transaction.commit();

        return res.status(200).json({
            success: true,
            message: 'House design published successfully.',
            designId
        });

    } catch (error) {
        if (transaction && transaction._aborted !== true) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error('Publish rollback error:', rollbackError);
            }
        }

        console.error('Publish house design error:', error);

        const validationMessages = [
            'Design not found for this architect.',
            'This design is already published.',
            'A design must contain exactly two floors.',
            'Both ground floor (0) and first floor (1) are required.',
            'Every floor must contain at least one room.',
            'Every floor must contain at least one wall.',
            'Upload at least one design file before publishing.'
        ];

        if (validationMessages.includes(error.message)) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to publish house design. Please try again.'
        });
    }
};

// Delete an unpublished house design

// Delete an unpublished house design
const deleteHouseDesign = async (req, res) => {
    let transaction;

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
        transaction = new sql.Transaction(pool);

        await transaction.begin();

        // 1. Verify design ownership and publication status.
        const designResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT IsPublished
                FROM HouseDesigns WITH (UPDLOCK, HOLDLOCK)
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID
            `);

        if (designResult.recordset.length === 0) {
            throw new Error('Design not found for this architect.');
        }

        if (designResult.recordset[0].IsPublished) {
            throw new Error('Published designs cannot be deleted.');
        }

        // 2. Delete openings belonging to the design's walls.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE DO
                FROM dbo.DesignOpenings DO
                INNER JOIN dbo.DesignWalls DW
                    ON DO.WallID = DW.WallID
                INNER JOIN dbo.DesignFloors DF
                    ON DW.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
            `);

        // 3. Delete shared-wall connections.
        // These reference both rooms and walls.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE SWC
                FROM dbo.DesignSharedWallConnections SWC
                WHERE EXISTS (
                    SELECT 1
                    FROM dbo.DesignRooms DR
                    INNER JOIN dbo.DesignFloors DF
                        ON DR.FloorID = DF.FloorID
                    WHERE DF.DesignID = @DesignID
                      AND (
                            DR.RoomID = SWC.Room1ID
                         OR DR.RoomID = SWC.Room2ID
                      )
                )
                OR EXISTS (
                    SELECT 1
                    FROM dbo.DesignWalls DW
                    INNER JOIN dbo.DesignFloors DF
                        ON DW.FloorID = DF.FloorID
                    WHERE DF.DesignID = @DesignID
                      AND (
                            DW.WallID = SWC.Wall1ID
                         OR DW.WallID = SWC.Wall2ID
                      )
                )
            `);

        // 4. Delete room finishing records before deleting rooms.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE DRF
                FROM dbo.DesignRoomFinishing DRF
                INNER JOIN dbo.DesignRooms DR
                    ON DRF.RoomID = DR.RoomID
                INNER JOIN dbo.DesignFloors DF
                    ON DR.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
            `);

                // Delete bathroom and kitchen fittings before deleting rooms.
            await transaction.request()
                .input('DesignID', sql.Int, designId)
                .query(`
                    DELETE DRBKF
                    FROM dbo.DesignRoomBathroomKitchenFittings DRBKF
                    INNER JOIN dbo.DesignRooms DR
                        ON DRBKF.RoomID = DR.RoomID
                    INNER JOIN dbo.DesignFloors DF
                        ON DR.FloorID = DF.FloorID
                    WHERE DF.DesignID = @DesignID
                `);

                // Delete electrical fittings before deleting rooms.
await transaction.request()
    .input('DesignID', sql.Int, designId)
    .query(`
        DELETE DREF
        FROM dbo.DesignRoomElectricalFittings DREF
        INNER JOIN dbo.DesignRooms DR
            ON DREF.RoomID = DR.RoomID
        INNER JOIN dbo.DesignFloors DF
            ON DR.FloorID = DF.FloorID
        WHERE DF.DesignID = @DesignID
    `);

        // 5. Delete room-wall relationships.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE DRW
                FROM dbo.DesignRoomWalls DRW
                INNER JOIN dbo.DesignRooms DR
                    ON DRW.RoomID = DR.RoomID
                INNER JOIN dbo.DesignFloors DF
                    ON DR.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
            `);

        // 6. Delete uploaded design files.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE FROM dbo.DesignFiles
                WHERE DesignID = @DesignID
            `);

        // 7. Delete rooms.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE DR
                FROM dbo.DesignRooms DR
                INNER JOIN dbo.DesignFloors DF
                    ON DR.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
            `);



        // 8. Delete pillars before deleting their referenced walls.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE DP
                FROM dbo.DesignPillars DP
                INNER JOIN dbo.DesignWalls DW
                    ON DP.WallID = DW.WallID
                INNER JOIN dbo.DesignFloors DF
                    ON DW.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
            `);

            // Delete beams before deleting walls.
await transaction.request()
    .input('DesignID', sql.Int, designId)
    .query(`
        DELETE DB
        FROM dbo.DesignBeams DB
        INNER JOIN dbo.DesignWalls DW
            ON DB.WallID = DW.WallID
        INNER JOIN dbo.DesignFloors DF
            ON DW.FloorID = DF.FloorID
        WHERE DF.DesignID = @DesignID
    `);

        // 9. Delete walls.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE DW
                FROM dbo.DesignWalls DW
                INNER JOIN dbo.DesignFloors DF
                    ON DW.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
            `);

        // 10. Delete roof slabs before deleting their referenced floors.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE DRS
                FROM dbo.DesignRoofSlabs DRS
                INNER JOIN dbo.DesignFloors DF
                    ON DRS.FloorID = DF.FloorID
                WHERE DF.DesignID = @DesignID
            `);

        // 11. Delete floors.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE FROM dbo.DesignFloors
                WHERE DesignID = @DesignID
            `);

        // 12. Finally, delete the house design.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                DELETE FROM dbo.HouseDesigns
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID
            `);

        await transaction.commit();

        return res.status(200).json({
            success: true,
            message: 'Unpublished house design deleted successfully.'
        });

    } catch (error) {
        if (transaction && transaction._aborted !== true) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error(
                    'Delete rollback error:',
                    rollbackError
                );
            }
        }

        console.error('Delete house design error:', error);

        if (
            error.message === 'Design not found for this architect.' ||
            error.message === 'Published designs cannot be deleted.'
        ) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to delete house design. Please try again.'
        });
    }
};

// Add a floor to an architect's house design
const addDesignFloor = async (req, res) => {
    try {
        const designId = Number(req.params.designId);

        const {
            floorName,
            floorNumber,
            wallHeight = 10,
            normalWallThickness = 9
        } = req.body;

        const parsedFloorNumber = Number(floorNumber);
        const parsedWallHeight = Number(wallHeight);
        const parsedThickness = Number(normalWallThickness);

        if (!Number.isInteger(designId) || designId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design ID.'
            });
        }

        if (
            typeof floorName !== 'string' ||
            !floorName.trim() ||
            ![0, 1].includes(parsedFloorNumber)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Valid floor name and floor number (0 or 1) are required.'
            });
        }

        if (floorName.trim().length > 100) {
            return res.status(400).json({
                success: false,
                message: 'Floor name cannot exceed 100 characters.'
            });
        }

        if (!Number.isFinite(parsedWallHeight) || parsedWallHeight <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Wall height must be a positive number.'
            });
        }

        if (![9, 4.5].includes(parsedThickness)) {
            return res.status(400).json({
                success: false,
                message: 'Normal wall thickness must be either 9 or 4.5 inches.'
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

        const result = await pool.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .input('FloorName', sql.NVarChar(100), floorName.trim())
            .input('FloorNumber', sql.Int, parsedFloorNumber)
            .input('WallHeight', sql.Decimal(8, 2), parsedWallHeight)
            .input('NormalWallThickness', sql.Decimal(5, 2), parsedThickness)
            .query(`
                IF NOT EXISTS (
                    SELECT 1
                    FROM HouseDesigns
                    WHERE DesignID = @DesignID
                      AND ArchitectID = @ArchitectID
                )
                    THROW 50011, 'Design not found for this architect.', 1;

                IF EXISTS (
                    SELECT 1
                    FROM HouseDesigns
                    WHERE DesignID = @DesignID
                      AND IsPublished = 1
                )
                    THROW 50012, 'Cannot add floors to a published design.', 1;

                IF EXISTS (
                    SELECT 1
                    FROM DesignFloors
                    WHERE DesignID = @DesignID
                      AND FloorNumber = @FloorNumber
                )
                    THROW 50013, 'This floor already exists for this design.', 1;

                INSERT INTO DesignFloors (
                    DesignID,
                    FloorName,
                    FloorNumber,
                    WallHeight,
                    NormalWallThickness
                )
                OUTPUT
                    INSERTED.FloorID,
                    INSERTED.DesignID,
                    INSERTED.FloorName,
                    INSERTED.FloorNumber,
                    INSERTED.WallHeight,
                    INSERTED.NormalWallThickness
                VALUES (
                    @DesignID,
                    @FloorName,
                    @FloorNumber,
                    @WallHeight,
                    @NormalWallThickness
                );
            `);

        return res.status(201).json({
            success: true,
            message: 'Floor added successfully.',
            floor: result.recordset?.[0] || null
        });

    } catch (error) {
        console.error('Add design floor error:', error);

        return res.status(400).json({
            success: false,
            message: error.message || 'Unable to add floor.'
        });
    }
};

// Add a room to an architect's design floor
const addDesignRoom = async (req, res) => {
    try {
        const floorId = parseInt(req.params.floorId, 10);
        const { roomName, length, width, roomType } = req.body;

        if (!Number.isInteger(floorId) || floorId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid floor ID.'
            });
        }

        if (
            typeof roomName !== 'string' ||
            typeof roomType !== 'string' ||
            !roomName.trim() ||
            !roomType.trim() ||
            length === undefined ||
            width === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: 'Room name, length, width, and room type are required.'
            });
        }

        const roomLength = Number(length);
        const roomWidth = Number(width);

        if (
            !Number.isFinite(roomLength) ||
            !Number.isFinite(roomWidth) ||
            roomLength <= 0 ||
            roomWidth <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Room length and width must be positive numbers.'
            });
        }

        if (
            roomName.trim().length > 100 ||
            roomType.trim().length > 50
        ) {
            return res.status(400).json({
                success: false,
                message: 'Room name or room type exceeds the allowed length.'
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

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('FloorID', sql.Int, floorId)
            .input('RoomName', sql.NVarChar(100), roomName.trim())
            .input('Length', sql.Decimal(8, 2), roomLength)
            .input('Width', sql.Decimal(8, 2), roomWidth)
            .input('RoomType', sql.NVarChar(50), roomType.trim())
            .query(`
                IF NOT EXISTS (
                    SELECT 1
                    FROM DesignFloors DF
                    INNER JOIN HouseDesigns HD
                        ON DF.DesignID = HD.DesignID
                    WHERE DF.FloorID = @FloorID
                      AND HD.ArchitectID = @ArchitectID
                      AND HD.IsPublished = 0
                )
                    THROW 50020,
                    'Floor not found, not owned by this architect, or design is published.',
                    1;

                INSERT INTO DesignRooms (
                    FloorID,
                    RoomName,
                    Length,
                    Width,
                    RoomType
                )
                OUTPUT
                    INSERTED.RoomID,
                    'Room added successfully.' AS Message
                VALUES (
                    @FloorID,
                    @RoomName,
                    @Length,
                    @Width,
                    @RoomType
                );
            `);

        return res.status(201).json({
            success: true,
            message: 'Room added successfully.',
            room: result.recordset?.[0] || null
        });

    } catch (error) {
        console.error('Add design room error:', error);

        return res.status(400).json({
            success: false,
            message: error.message || 'Unable to add room.'
        });
    }
};

// Add a wall to an architect's design floor
// ADD DESIGN WALL
const addDesignWall = async (req, res) => {
    try {
        const floorId = Number(req.params.floorId);

        const {
            wallName,
            length,
            height,
            thickness,
            sharedThickness = null,
        } = req.body;

        const wallLength = Number(length);
        const wallHeight = Number(height);
        const wallThickness = Number(thickness);

        const sharedWallThickness =
            sharedThickness === null ||
            sharedThickness === undefined ||
            sharedThickness === ''
                ? null
                : Number(sharedThickness);

        // Validate floor ID
        if (!Number.isInteger(floorId) || floorId <= 0) {
            return res.status(400).json({
                message: 'Invalid floor ID.',
            });
        }

        // Validate wall dimensions
        if (
            !Number.isFinite(wallLength) ||
            wallLength <= 0 ||
            !Number.isFinite(wallHeight) ||
            wallHeight <= 0
        ) {
            return res.status(400).json({
                message: 'Wall length and height must be greater than zero.',
            });
        }

        // Normal wall thickness: only 9 or 4.5 inches
        if (![9, 4.5].includes(wallThickness)) {
            return res.status(400).json({
                message: 'Normal wall thickness must be either 9 or 4.5 inches.',
            });
        }

        // Shared wall thickness: only 9 or 4.5 inches
        if (
            sharedWallThickness !== null &&
            ![9, 4.5].includes(sharedWallThickness)
        ) {
            return res.status(400).json({
                message: 'Shared wall thickness must be either 9 or 4.5 inches.',
            });
        }

        if (
            wallName !== undefined &&
            wallName !== null &&
            String(wallName).length > 100
        ) {
            return res.status(400).json({
                message: 'Wall name cannot exceed 100 characters.',
            });
        }

        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                message: 'Architect profile not found.',
            });
        }

        const pool = await poolPromise;

        // Verify floor ownership and design status
        const floorResult = await pool.request()
            .input('floorId', sql.Int, floorId)
            .input('architectId', sql.Int, architectId)
            .query(`
                SELECT
                    DF.FloorID,
                    DF.DesignID
                FROM DesignFloors DF
                INNER JOIN HouseDesigns HD
                    ON HD.DesignID = DF.DesignID
                WHERE DF.FloorID = @floorId
                    AND HD.ArchitectID = @architectId
                    AND HD.IsPublished = 0
            `);

        if (!floorResult.recordset.length) {
            return res.status(404).json({
                message: 'Floor not found or you are not authorized to modify it.',
            });
        }

        // Insert wall with separate normal/shared thickness values
        const result = await pool.request()
            .input('floorId', sql.Int, floorId)
            .input(
                'wallName',
                sql.NVarChar(200),
                wallName ? String(wallName).trim() : null
            )
            .input('length', sql.Decimal(8, 2), wallLength)
            .input('height', sql.Decimal(8, 2), wallHeight)
            .input(
                'thickness',
                sql.Decimal(5, 2),
                wallThickness
            )
            .input(
                'sharedThickness',
                sql.Decimal(5, 2),
                sharedWallThickness
            )
            .query(`
                INSERT INTO DesignWalls (
                    FloorID,
                    WallName,
                    Length,
                    Height,
                    Thickness,
                    SharedThickness
                )
                OUTPUT INSERTED.*
                VALUES (
                    @floorId,
                    @wallName,
                    @length,
                    @height,
                    @thickness,
                    @sharedThickness
                )
            `);

        return res.status(201).json({
            message: 'Wall added successfully.',
            wall: result.recordset[0],
        });

    } catch (error) {
        console.error('addDesignWall error:', error);

        return res.status(500).json({
            message: 'Unable to add wall.',
            error: error.message,
        });
    }
};

// Add a door or window to an architect's design wall
const addDesignOpening = async (req, res) => {
    try {
        const wallId = Number(req.params.wallId);

        const {
            openingType,
            openingName,
            width,
            height,
            position
        } = req.body;

        if (!Number.isInteger(wallId) || wallId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid wall ID.'
            });
        }

        if (
            !['Door', 'Window'].includes(openingType) ||
            width === undefined ||
            height === undefined ||
            position === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: 'Valid opening type, width, height, and position are required.'
            });
        }

        const openingWidth = Number(width);
        const openingHeight = Number(height);
        const openingPosition = Number(position);

        if (
            !Number.isFinite(openingWidth) ||
            !Number.isFinite(openingHeight) ||
            !Number.isFinite(openingPosition) ||
            openingWidth <= 0 ||
            openingHeight <= 0 ||
            openingPosition < 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Opening dimensions or position are invalid.'
            });
        }

        if (
            openingName !== undefined &&
            openingName !== null &&
            (
                typeof openingName !== 'string' ||
                openingName.trim().length > 100
            )
        ) {
            return res.status(400).json({
                success: false,
                message: 'Opening name cannot exceed 100 characters.'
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

        // Verify wall ownership and retrieve its dimensions.
        const wallResult = await pool.request()
            .input('WallID', sql.Int, wallId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    DW.WallID,
                    DW.Length,
                    DW.Height
                FROM DesignWalls DW
                INNER JOIN DesignFloors DF
                    ON DW.FloorID = DF.FloorID
                INNER JOIN HouseDesigns HD
                    ON DF.DesignID = HD.DesignID
                WHERE DW.WallID = @WallID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (wallResult.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Wall not found, not owned by this architect, or design is published.'
            });
        }

        const wall = wallResult.recordset[0];
        
        if (openingWidth > Number(wall.Length)) {
            return res.status(400).json({
                success: false,
                message: 'Opening width cannot exceed wall length.'
            });
        }

        if (openingHeight > Number(wall.Height)) {
            return res.status(400).json({
                success: false,
                message: 'Opening exceeds the wall height.'
            });
        }

        
        const result = await pool.request()
            .input('WallID', sql.Int, wallId)
            .input('OpeningType', sql.NVarChar(30), openingType)
            .input(
                'OpeningName',
                sql.NVarChar(100),
                openingName?.trim() || null
            )
            .input('Width', sql.Decimal(8, 2), openingWidth)
            .input('Height', sql.Decimal(8, 2), openingHeight)
            .input('Position', sql.Decimal(8, 2), openingPosition)
            .query(`
                INSERT INTO DesignOpenings (
                    WallID,
                    OpeningType,
                    OpeningName,
                    Width,
                    Height,
                    Position
                )
                OUTPUT
                    INSERTED.OpeningID,
                    INSERTED.WallID,
                    INSERTED.OpeningType,
                    INSERTED.OpeningName,
                    INSERTED.Width,
                    INSERTED.Height,
                    INSERTED.Position
                VALUES (
                    @WallID,
                    @OpeningType,
                    @OpeningName,
                    @Width,
                    @Height,
                    @Position
                );
            `);

        return res.status(201).json({
            success: true,
            message: 'Door or window added successfully.',
            opening: result.recordset[0] || null
        });

    } catch (error) {
        console.error('Add design opening error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to add opening.'
        });
    }
};

const linkRoomWall = async (req, res) => {
    try {
        const roomId = Number(req.params.roomId);
        const wallId = Number(req.params.wallId);
        const { wallCode } = req.body;

        const hasSharedThickness =
            Object.prototype.hasOwnProperty.call(
                req.body,
                'sharedThickness'
            );

        // 1. Validate IDs and wall code
        if (
            !Number.isInteger(roomId) || roomId <= 0 ||
            !Number.isInteger(wallId) || wallId <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Valid RoomID and WallID are required.'
            });
        }

        if (!['W1', 'W2', 'W3', 'W4'].includes(wallCode)) {
            return res.status(400).json({
                success: false,
                message: 'A valid WallCode (W1-W4) is required.'
            });
        }

        // 2. Validate optional shared thickness
        let parsedSharedThickness = null;

        if (hasSharedThickness) {
            const rawValue = req.body.sharedThickness;

            parsedSharedThickness =
                rawValue === null ||
                rawValue === undefined ||
                rawValue === ''
                    ? null
                    : Number(rawValue);

            if (
                parsedSharedThickness !== null &&
                ![9, 4.5].includes(parsedSharedThickness)
            ) {
                return res.status(400).json({
                    success: false,
                    message:
                        'Shared wall thickness must be either 9 or 4.5 inches.'
                });
            }
        }

        // 3. Verify architect
        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        // 4. Verify room ownership
        const roomResult = await pool.request()
            .input('RoomID', sql.Int, roomId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    F.FloorID,
                    D.DesignID
                FROM DesignRooms R
                INNER JOIN DesignFloors F
                    ON R.FloorID = F.FloorID
                INNER JOIN HouseDesigns D
                    ON F.DesignID = D.DesignID
                WHERE R.RoomID = @RoomID
                  AND D.ArchitectID = @ArchitectID
                  AND D.IsPublished = 0
            `);

        if (!roomResult.recordset.length) {
            return res.status(404).json({
                success: false,
                message:
                    'Room not found, not owned by this architect, or its design is published.'
            });
        }

        // 5. Verify wall ownership
        const wallResult = await pool.request()
            .input('WallID', sql.Int, wallId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    W.FloorID,
                    D.DesignID
                FROM DesignWalls W
                INNER JOIN DesignFloors F
                    ON W.FloorID = F.FloorID
                INNER JOIN HouseDesigns D
                    ON F.DesignID = D.DesignID
                WHERE W.WallID = @WallID
                  AND D.ArchitectID = @ArchitectID
                  AND D.IsPublished = 0
            `);

        if (!wallResult.recordset.length) {
            return res.status(404).json({
                success: false,
                message:
                    'Wall not found, not owned by this architect, or its design is published.'
            });
        }

        const room = roomResult.recordset[0];
        const wall = wallResult.recordset[0];

        if (
            Number(room.DesignID) !== Number(wall.DesignID) ||
            Number(room.FloorID) !== Number(wall.FloorID)
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'Room and wall must belong to the same floor and design.'
            });
        }

        // 6. Save only the room-to-physical-wall membership.
        // Shared lengths and open states belong in
        // DesignSharedWallConnections, not DesignRoomWalls.
        const request = pool.request()
            .input('RoomID', sql.Int, roomId)
            .input('WallID', sql.Int, wallId)
            .input('WallCode', sql.NVarChar(20), wallCode)
            .input(
                'UpdateSharedThickness',
                sql.Bit,
                hasSharedThickness ? 1 : 0
            )
            .input(
                'SharedThickness',
                sql.Decimal(5, 2),
                parsedSharedThickness
            );

        await request.query(`
            IF EXISTS (
                SELECT 1
                FROM dbo.DesignRoomWalls
                WHERE RoomID = @RoomID
                  AND WallID = @WallID
            )
            BEGIN
                UPDATE dbo.DesignRoomWalls
                SET
                    WallCode = @WallCode,
                    SharedLength = NULL,
                    IsOpen = 0
                WHERE RoomID = @RoomID
                  AND WallID = @WallID;
            END
            ELSE
            BEGIN
                INSERT INTO dbo.DesignRoomWalls (
                    RoomID,
                    WallID,
                    WallCode,
                    SharedLength,
                    IsOpen
                )
                VALUES (
                    @RoomID,
                    @WallID,
                    @WallCode,
                    NULL,
                    0
                );
            END;

            IF @UpdateSharedThickness = 1
            BEGIN
                UPDATE dbo.DesignWalls
                SET SharedThickness = @SharedThickness
                WHERE WallID = @WallID;
            END;
        `);

        return res.status(200).json({
            success: true,
            message: 'Room-wall membership saved successfully.',
            roomId,
            wallId,
            wallCode
        });

    } catch (error) {
        console.error('Link Room Wall Error:', error);

        return res.status(500).json({
            success: false,
            message: 'Failed to link room and wall.'
        });
    }
};

const unlinkRoomWall = async (req, res) => {
    try {
        const roomId = Number(req.params.roomId);
        const wallId = Number(req.params.wallId);

        if (
            !Number.isInteger(roomId) || roomId <= 0 ||
            !Number.isInteger(wallId) || wallId <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Valid room ID and wall ID are required.'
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

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('RoomID', sql.Int, roomId)
            .input('WallID', sql.Int, wallId)
            .query(`
                DECLARE @RoomFloorID INT;
                DECLARE @WallFloorID INT;

                SELECT @RoomFloorID = DR.FloorID
                FROM dbo.DesignRooms DR
                INNER JOIN dbo.DesignFloors DF
                    ON DR.FloorID = DF.FloorID
                INNER JOIN dbo.HouseDesigns HD
                    ON DF.DesignID = HD.DesignID
                WHERE DR.RoomID = @RoomID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0;

                SELECT @WallFloorID = DW.FloorID
                FROM dbo.DesignWalls DW
                INNER JOIN dbo.DesignFloors DF
                    ON DW.FloorID = DF.FloorID
                INNER JOIN dbo.HouseDesigns HD
                    ON DF.DesignID = HD.DesignID
                WHERE DW.WallID = @WallID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0;

                IF @RoomFloorID IS NULL OR @WallFloorID IS NULL
                    THROW 50046,
                    'Room or wall not found, not owned by this architect, or design is published.', 1;

                IF @RoomFloorID <> @WallFloorID
                    THROW 50047,
                    'Room and wall must belong to the same floor.', 1;

                IF NOT EXISTS (
                    SELECT 1
                    FROM dbo.DesignRoomWalls
                    WHERE RoomID = @RoomID
                      AND WallID = @WallID
                )
                    THROW 50048,
                    'Room and wall are not linked.', 1;

                -- Remove only this room's relationship.
                -- Do not delete the physical wall or other rooms' relationships.
                -- Remove connections involving this specific room-wall pair.
                    DELETE FROM dbo.DesignSharedWallConnections
                    WHERE (Room1ID = @RoomID AND Wall1ID = @WallID)
                    OR (Room2ID = @RoomID AND Wall2ID = @WallID);

                    -- Remove only this room's physical-wall relationship.
                    DELETE FROM dbo.DesignRoomWalls
                    WHERE RoomID = @RoomID
                    AND WallID = @WallID;
                SELECT
                    @RoomID AS RoomID,
                    @WallID AS WallID,
                    'Room and wall unlinked successfully.' AS Message;
            `);

        return res.status(200).json({
            success: true,
            message: result.recordset?.[0]?.Message ||
                'Room and wall unlinked successfully.',
            roomId,
            wallId
        });

    } catch (error) {
        console.error('Unlink room wall error:', error);

        if (error.number >= 50000 && error.number <= 59999) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to unlink room and wall.'
        });
    }
};

// Upload a design file for an architect's unpublished house design
const uploadDesignFile = async (req, res) => {
    try {
        const designId = Number(req.params.designId);

        if (!Number.isInteger(designId) || designId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design ID.'
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Please select a file to upload.'
            });
        }

        const { purpose, floorNumber } = req.body;

        const validPurposes = [
            'FloorPlan',
            'FrontElevation',
            'Other'
        ];

        if (!validPurposes.includes(purpose)) {
            return res.status(400).json({
                success: false,
                message: 'Valid file purpose is required.'
            });
        }

        let selectedFloorNumber = null;

        if (purpose === 'FloorPlan') {
            selectedFloorNumber = Number(floorNumber);

            if (![0, 1].includes(selectedFloorNumber)) {
                return res.status(400).json({
                    success: false,
                    message: 'Floor plan requires floor number 0 or 1.'
                });
            }
        } else if (
            floorNumber !== undefined &&
            floorNumber !== null &&
            floorNumber !== ''
        ) {
            return res.status(400).json({
                success: false,
                message: 'Only floor plans can have a floor number.'
            });
        }

        const buffer = req.file.buffer;
        const mimeType = req.file.mimetype;

        const isValidFile =
            (mimeType === 'image/jpeg' &&
                buffer[0] === 0xFF &&
                buffer[1] === 0xD8 &&
                buffer[2] === 0xFF) ||

            (mimeType === 'image/png' &&
                buffer.subarray(0, 8).equals(
                    Buffer.from([
                        0x89, 0x50, 0x4E, 0x47,
                        0x0D, 0x0A, 0x1A, 0x0A
                    ])
                )) ||

            (mimeType === 'image/webp' &&
                buffer.toString('ascii', 0, 4) === 'RIFF' &&
                buffer.toString('ascii', 8, 12) === 'WEBP') ||

            (mimeType === 'application/pdf' &&
                buffer.toString('ascii', 0, 5) === '%PDF-');

        if (!isValidFile) {
            return res.status(400).json({
                success: false,
                message: 'The file content does not match its selected file type.'
            });
        }

        const fileName = req.file.originalname;
        const fileType = req.file.mimetype;

        if (fileName.length > 255 || fileType.length > 50) {
            return res.status(400).json({
                success: false,
                message: 'File name or file type exceeds the allowed length.'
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
const transaction = new sql.Transaction(pool);

let savedFile;

try {
    await transaction.begin();

    // Verify design ownership and publication status.
    const designResult = await transaction.request()
        .input('ArchitectID', sql.Int, architectId)
        .input('DesignID', sql.Int, designId)
        .query(`
            SELECT DesignID
            FROM HouseDesigns WITH (UPDLOCK, HOLDLOCK)
            WHERE DesignID = @DesignID
              AND ArchitectID = @ArchitectID
              AND IsPublished = 0
        `);

    if (designResult.recordset.length === 0) {
        throw new Error(
            'Design not found, not owned by this architect, or design is published.'
        );
    }

    // Validate floor plan selection.
    if (purpose === 'FloorPlan') {
        const floorResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .input('FloorNumber', sql.Int, selectedFloorNumber)
            .query(`
                SELECT FloorID
                FROM DesignFloors
                WHERE DesignID = @DesignID
                  AND FloorNumber = @FloorNumber
            `);

        if (floorResult.recordset.length === 0) {
            throw new Error('The selected floor does not exist.');
        }
    }

    // Replace an existing floor plan or front elevation.
    if (purpose === 'FloorPlan' || purpose === 'FrontElevation') {
        const existingResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .input('FilePurpose', sql.NVarChar(60), purpose)
            .input('FloorNumber', sql.Int, selectedFloorNumber)
            .query(`
                SELECT TOP 1 FileID
                FROM DesignFiles WITH (UPDLOCK, HOLDLOCK)
                WHERE DesignID = @DesignID
                  AND FilePurpose = @FilePurpose
                  AND (
                      (@FilePurpose = 'FloorPlan'
                       AND FloorNumber = @FloorNumber)
                      OR
                      (@FilePurpose = 'FrontElevation')
                  )
            `);

        if (existingResult.recordset.length > 0) {
            const existingFileId = existingResult.recordset[0].FileID;

            await transaction.request()
                .input('FileID', sql.Int, existingFileId)
                .input('FileName', sql.NVarChar(255), fileName)
                .input('FileType', sql.NVarChar(50), fileType)
                .input('FileData', sql.VarBinary(sql.MAX), buffer)
                .query(`
                    UPDATE DesignFiles
                    SET
                        FileName = @FileName,
                        FileType = @FileType,
                        FileData = @FileData,
                        UploadedAt = SYSDATETIME()
                    WHERE FileID = @FileID
                `);

            savedFile = {
                FileID: existingFileId,
                Message: 'Design file uploaded or replaced successfully.'
            };

        } else {
            const insertResult = await transaction.request()
                .input('DesignID', sql.Int, designId)
                .input('FileName', sql.NVarChar(255), fileName)
                .input('FileType', sql.NVarChar(50), fileType)
                .input('FileData', sql.VarBinary(sql.MAX), buffer)
                .input('FilePurpose', sql.NVarChar(60), purpose)
                .input('FloorNumber', sql.Int, selectedFloorNumber)
                .query(`
                    INSERT INTO DesignFiles (
                        DesignID,
                        FileName,
                        FileType,
                        FileData,
                        FilePurpose,
                        FloorNumber
                    )
                    OUTPUT INSERTED.FileID
                    VALUES (
                        @DesignID,
                        @FileName,
                        @FileType,
                        @FileData,
                        @FilePurpose,
                        @FloorNumber
                    )
                `);

            savedFile = {
                FileID: insertResult.recordset[0].FileID,
                Message: 'Design file uploaded or replaced successfully.'
            };
        }

        } else {
            // Other files are always inserted as separate records.
            const insertResult = await transaction.request()
                .input('DesignID', sql.Int, designId)
                .input('FileName', sql.NVarChar(255), fileName)
                .input('FileType', sql.NVarChar(50), fileType)
                .input('FileData', sql.VarBinary(sql.MAX), buffer)
                .query(`
                    INSERT INTO DesignFiles (
                        DesignID,
                        FileName,
                        FileType,
                        FileData,
                        FilePurpose,
                        FloorNumber
                    )
                    OUTPUT INSERTED.FileID
                    VALUES (
                        @DesignID,
                        @FileName,
                        @FileType,
                        @FileData,
                        'Other',
                        NULL
                    )
                `);

            savedFile = {
                FileID: insertResult.recordset[0].FileID,
                Message: 'Design file uploaded or replaced successfully.'
            };
        }

        await transaction.commit();

    } catch (error) {
        try {
            await transaction.rollback();
        } catch (rollbackError) {
            console.error('Upload file rollback error:', rollbackError);
        }

        throw error;
    }
    return res.status(201).json({
        success: true,
        message: savedFile?.Message ||
            'Design file uploaded successfully.',
        file: {
            FileID: savedFile?.FileID,
            FileName: fileName,
            FileType: fileType,
            FilePurpose: purpose,
            FloorNumber: selectedFloorNumber,
            DesignID: designId
        }
    });
    } catch (error) {
        console.error('Upload design file error:', error);

        if (error.number >= 50000 && error.number <= 59999) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to upload design file. Please try again.'
        });
    }
};


const saveDesignBOQ = async (req, res) => {
    let transaction;

    try {
        const designId = Number(req.params.designId);
        const floorNumber = Number(req.params.floorNumber);
        const { items } = req.body;

        if (!Number.isInteger(designId) || designId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design ID.'
            });
        }

        if (![0, 1].includes(floorNumber)) {
            return res.status(400).json({
                success: false,
                message: 'Floor number must be 0 or 1.'
            });
        }

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'At least one BOQ item is required.'
            });
        }

        const normalizedItems = [];

        for (const item of items) {
            const material = item.material;
            const unit = item.unit;
            const quantity = Number(item.quantity);

            if (
                typeof material !== 'string' ||
                !material.trim() ||
                material.trim().length > 100 ||
                typeof unit !== 'string' ||
                !unit.trim() ||
                unit.trim().length > 60 ||
                !Number.isFinite(quantity) ||
                quantity <= 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Each BOQ item must have a valid material, positive quantity, and unit.'
                });
            }

            normalizedItems.push({
                material: material.trim(),
                quantity,
                unit: unit.trim()
            });
        }

        // Prevent duplicate material names.
        const materialNames = normalizedItems.map(
            item => item.material.toLowerCase()
        );

        if (new Set(materialNames).size !== materialNames.length) {
            return res.status(400).json({
                success: false,
                message: 'Duplicate materials are not allowed in the same floor BOQ.'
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
        transaction = new sql.Transaction(pool);

        await transaction.begin();

        // Verify design ownership and editing status.
        const designResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DesignID
                FROM HouseDesigns WITH (UPDLOCK, HOLDLOCK)
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID
                  AND IsPublished = 0
            `);

        if (designResult.recordset.length === 0) {
            throw new Error(
                'Design not found or not available for editing.'
            );
        }

        // Find the selected floor.
        const floorResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .input('FloorNumber', sql.Int, floorNumber)
            .query(`
                SELECT FloorID
                FROM DesignFloors
                WHERE DesignID = @DesignID
                  AND FloorNumber = @FloorNumber
            `);

        if (floorResult.recordset.length === 0) {
            throw new Error('Selected floor does not exist.');
        }

        const floorId = floorResult.recordset[0].FloorID;

        // Delete the previous BOQ for this floor.
        await transaction.request()
            .input('FloorID', sql.Int, floorId)
            .query(`
                DELETE FROM DesignBOQItems
                WHERE FloorID = @FloorID
            `);

        // Insert the new BOQ items.
        for (const item of normalizedItems) {
            await transaction.request()
                .input('FloorID', sql.Int, floorId)
                .input('MaterialName', sql.NVarChar(100), item.material)
                .input(
                    'RequiredQuantity',
                    sql.Decimal(14, 3),
                    item.quantity
                )
                .input('Unit', sql.NVarChar(60), item.unit)
                .query(`
                    INSERT INTO DesignBOQItems (
                        FloorID,
                        MaterialName,
                        RequiredQuantity,
                        Unit
                    )
                    VALUES (
                        @FloorID,
                        @MaterialName,
                        @RequiredQuantity,
                        @Unit
                    )
                `);
        }

        await transaction.commit();
        transaction = null;

        return res.status(200).json({
            success: true,
            message: 'Floor BOQ saved successfully.',
            boq: {
                designId,
                floorNumber,
                totalItems: normalizedItems.length,
                items: normalizedItems
            }
        });

    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error('Save BOQ rollback error:', rollbackError);
            }
        }

        console.error('Save design BOQ error:', error);

        const validationMessages = [
            'Design not found or not available for editing.',
            'Selected floor does not exist.'
        ];

        if (validationMessages.includes(error.message)) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to save BOQ. Please try again.'
        });
    }
};


const getDesignBOQ = async (req, res) => {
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

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('DesignID', sql.Int, designId)
            .query(`
                IF NOT EXISTS (
                    SELECT 1
                    FROM HouseDesigns
                    WHERE DesignID = @DesignID
                      AND ArchitectID = @ArchitectID
                )
                    THROW 50056, 'Design not found for this architect.', 1;

                SELECT
                    DF.FloorID,
                    DF.FloorNumber,
                    DF.FloorName,
                    BI.BOQItemID,
                    BI.MaterialName,
                    BI.RequiredQuantity,
                    BI.Unit
                FROM DesignFloors DF
                LEFT JOIN DesignBOQItems BI
                    ON DF.FloorID = BI.FloorID
                WHERE DF.DesignID = @DesignID
                ORDER BY
                    DF.FloorNumber,
                    BI.BOQItemID;
            `);

        const rows = result.recordset || [];

        const groundFloor = rows
            .filter(row =>
                row.FloorNumber === 0 &&
                row.BOQItemID !== null
            )
            .map(row => ({
                boqItemId: row.BOQItemID,
                material: row.MaterialName,
                quantity: Number(row.RequiredQuantity),
                unit: row.Unit
            }));

        const firstFloor = rows
            .filter(row =>
                row.FloorNumber === 1 &&
                row.BOQItemID !== null
            )
            .map(row => ({
                boqItemId: row.BOQItemID,
                material: row.MaterialName,
                quantity: Number(row.RequiredQuantity),
                unit: row.Unit
            }));

        return res.status(200).json({
            success: true,
            message: 'Design BOQ retrieved successfully.',
            designId,
            boq: {
                groundFloor,
                firstFloor
            }
        });

    } catch (error) {
        console.error('Get design BOQ error:', error);

        if (error.number === 50056) {
            return res.status(404).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve design BOQ.'
        });
    }
};


const calculateDesignBOQ = async (req, res) => {
    let transaction;

    // Estimating assumptions. These are configurable defaults,
    // not a claim of formal Pakistani code compliance.
    const ASSUMPTIONS = {
        bricksPerCft: 13.5,
        brickWastage: 1.05,

        masonryMortarFraction: 0.25,
        masonryDryFactor: 1.33,
        masonryCementRatio: 1,
        masonrySandRatio: 6,

        concreteDryFactor: 1.54,
        concreteWastage: 1.03,
        concreteCementRatio: 1,
        concreteSandRatio: 2,
        concreteCrushRatio: 4,

        cementBagVolumeCft: 1.25,
        steelWastage: 1.05
    };

    const round3 = (value) =>
        Math.round((value + Number.EPSILON) * 1000) / 1000;

    const addMaterial = (items, material, quantity, unit) => {
        const rounded = round3(quantity);

        if (Number.isFinite(rounded) && rounded > 0) {
            items.push({
                material,
                quantity: rounded,
                unit
            });
        }
    };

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

        transaction = new sql.Transaction(pool);

        await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

        // Verify ownership and prevent calculation on published designs.
        const designResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DesignID
                FROM HouseDesigns WITH (UPDLOCK, HOLDLOCK)
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID
                  AND IsPublished = 0;
            `);

        if (!designResult.recordset.length) {
            throw new Error(
                'Design not found or not available for editing.'
            );
        }

        // Retrieve all saved design measurements.
        const dataResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    DF.FloorID,
                    DF.FloorNumber,
                    DF.FloorName,
                    DF.WallHeight
                FROM DesignFloors DF
                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1)
                ORDER BY DF.FloorNumber;

                SELECT
                    DW.WallID,
                    DW.FloorID,
                    DW.Length,
                    DW.Height,
                    DW.Thickness
                FROM DesignWalls DW
                INNER JOIN DesignFloors DF
                    ON DF.FloorID = DW.FloorID
                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1);

                SELECT
                    DO.WallID,
                    DO.Width,
                    DO.Height
                FROM DesignOpenings DO
                INNER JOIN DesignWalls DW
                    ON DW.WallID = DO.WallID
                INNER JOIN DesignFloors DF
                    ON DF.FloorID = DW.FloorID
                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1);

                SELECT
                    DB.WallID,
                    DB.WidthInches,
                    DB.DepthInches,
                    DB.StartPosition,
                    DB.EndPosition
                FROM DesignBeams DB
                INNER JOIN DesignWalls DW
                    ON DW.WallID = DB.WallID
                INNER JOIN DesignFloors DF
                    ON DF.FloorID = DW.FloorID
                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1);

                SELECT
                    DP.PillarID,
                    COALESCE(DR.FloorID, DW.FloorID) AS FloorID,
                    DP.WallID,
                    DP.WidthInches,
                    DP.DepthInches
                FROM DesignPillars DP
                LEFT JOIN DesignRooms DR
                    ON DR.RoomID = DP.RoomID
                LEFT JOIN DesignWalls DW
                    ON DW.WallID = DP.WallID
                INNER JOIN DesignFloors DF
                    ON DF.FloorID = COALESCE(DR.FloorID, DW.FloorID)
                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1);

                SELECT
                    RS.FloorID,
                    RS.Length,
                    RS.Width,
                    RS.SteelDiameter,
                    RS.SlabThickness,
                    RS.SteelSpacing
                FROM DesignRoofSlabs RS
                INNER JOIN DesignFloors DF
                    ON DF.FloorID = RS.FloorID
                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1);
            `);

        const [
            floors,
            walls,
            openings,
            beams,
            pillars,
            slabs
        ] = dataResult.recordsets;

        if (
            !floors ||
            !floors.some(f => f.FloorNumber === 0) ||
            !floors.some(f => f.FloorNumber === 1)
        ) {
            throw new Error(
                'Both Ground Floor and First Floor must exist.'
            );
        }

        const generatedFloors = [];

        for (const floor of floors) {
            const floorId = floor.FloorID;

            const floorWalls = walls.filter(
                wall => wall.FloorID === floorId
            );

            const floorBeams = beams.filter(
                beam => floorWalls.some(
                    wall => wall.WallID === beam.WallID
                )
            );

            const floorPillars = pillars.filter(
                pillar => pillar.FloorID === floorId
            );

            const floorSlab = slabs.find(
                slab => slab.FloorID === floorId
            );

            let grossWallVolume = 0;
            let openingVolume = 0;
            let wallBeamVolume = 0;
            let wallPillarVolume = 0;

            // Count each DesignWalls row once.
            // Shared room-wall relationships are not summed.
            for (const wall of floorWalls) {
                const length = Number(wall.Length);
                const height = Number(wall.Height);
                const thickness = Number(wall.Thickness);

                if (
                    !Number.isFinite(length) ||
                    !Number.isFinite(height) ||
                    !Number.isFinite(thickness) ||
                    length <= 0 ||
                    height <= 0 ||
                    thickness <= 0
                ) {
                    continue;
                }

                const wallVolume =
                    length * height * (thickness / 12);

                grossWallVolume += wallVolume;

                const wallOpenings = openings.filter(
                    opening => opening.WallID === wall.WallID
                );

                for (const opening of wallOpenings) {
                    const width = Number(opening.Width);
                    const openingHeight = Number(opening.Height);

                    if (
                        Number.isFinite(width) &&
                        Number.isFinite(openingHeight) &&
                        width > 0 &&
                        openingHeight > 0
                    ) {
                        openingVolume +=
                            width *
                            openingHeight *
                            (thickness / 12);
                    }
                }
            }

            // Beam concrete. Beam dimensions are inches;
            // start/end positions are feet.
            let beamConcreteVolume = 0;

            for (const beam of floorBeams) {
                const width = Number(beam.WidthInches);
                const depth = Number(beam.DepthInches);
                const start = Number(beam.StartPosition);
                const end = Number(beam.EndPosition);

                if (
                    width > 0 &&
                    depth > 0 &&
                    Number.isFinite(start) &&
                    Number.isFinite(end) &&
                    end > start
                ) {
                    const volume =
                        (width * depth / 144) * (end - start);

                    beamConcreteVolume += volume;

                    // The beam is wall-linked. Deduct its volume
                    // from masonry to avoid counting that same
                    // embedded portion as both brickwork and RCC.
                    wallBeamVolume += volume;
                }
            }

            // Pillar concrete. Pillar height is estimated using
            // the floor's stored wall/storey height.
            let pillarConcreteVolume = 0;

            const floorHeight = Number(floor.WallHeight);

            for (const pillar of floorPillars) {
                const width = Number(pillar.WidthInches);
                const depth = Number(pillar.DepthInches);

                if (
                    width > 0 &&
                    depth > 0 &&
                    floorHeight > 0
                ) {
                    const volume =
                        (width * depth / 144) * floorHeight;

                    pillarConcreteVolume += volume;

                    // Only wall-linked pillars are deducted from
                    // wall masonry. Room-linked pillars are treated
                    // as separate structural columns.
                    if (pillar.WallID !== null) {
                        wallPillarVolume += volume;
                    }
                }
            }

            // Net brickwork after openings and embedded RCC.
            const masonryVolume = Math.max(
                0,
                grossWallVolume -
                openingVolume -
                wallBeamVolume -
                wallPillarVolume
            );

            // Brick quantity with wastage.
            const bricks =
                masonryVolume *
                ASSUMPTIONS.bricksPerCft *
                ASSUMPTIONS.brickWastage;

            // Masonry mortar material quantities.
            const wetMortarVolume =
                masonryVolume *
                ASSUMPTIONS.masonryMortarFraction;

            const dryMortarVolume =
                wetMortarVolume *
                ASSUMPTIONS.masonryDryFactor;

            const masonryRatioTotal =
                ASSUMPTIONS.masonryCementRatio +
                ASSUMPTIONS.masonrySandRatio;

            const masonryCementBags =
                (
                    dryMortarVolume *
                    ASSUMPTIONS.masonryCementRatio /
                    masonryRatioTotal
                ) / ASSUMPTIONS.cementBagVolumeCft;

            const masonrySand =
                dryMortarVolume *
                ASSUMPTIONS.masonrySandRatio /
                masonryRatioTotal;

            // RCC concrete: slab + beams + pillars.
            let slabConcreteVolume = 0;
            let slabSteelKg = 0;

            if (floorSlab) {
                const length = Number(floorSlab.Length);
                const width = Number(floorSlab.Width);
                const thickness = Number(floorSlab.SlabThickness);

                if (
                    length > 0 &&
                    width > 0 &&
                    thickness > 0
                ) {
                    slabConcreteVolume =
                        length * width * (thickness / 12);

                    // One reinforcement mat with bars in two
                    // perpendicular directions.
                    const spacing = Number(floorSlab.SteelSpacing);
                    const diameter = Number(floorSlab.SteelDiameter);

                    if (spacing > 0 && diameter > 0) {
                        const barsAlongLength =
                            Math.ceil((width * 12) / spacing) + 1;

                        const barsAlongWidth =
                            Math.ceil((length * 12) / spacing) + 1;

                        const totalBarLengthFeet =
                            (barsAlongLength * length) +
                            (barsAlongWidth * width);

                        const totalBarLengthMetres =
                            totalBarLengthFeet * 0.3048;

                        const unitWeightKgPerMetre =
                            (diameter * diameter) / 162;

                        slabSteelKg =
                            totalBarLengthMetres *
                            unitWeightKgPerMetre *
                            ASSUMPTIONS.steelWastage;
                    }
                }
            }

            const totalRccVolume =
                slabConcreteVolume +
                beamConcreteVolume +
                pillarConcreteVolume;

            const dryConcreteVolume =
                totalRccVolume *
                ASSUMPTIONS.concreteDryFactor *
                ASSUMPTIONS.concreteWastage;

            const concreteRatioTotal =
                ASSUMPTIONS.concreteCementRatio +
                ASSUMPTIONS.concreteSandRatio +
                ASSUMPTIONS.concreteCrushRatio;

            const concreteCementBags =
                (
                    dryConcreteVolume *
                    ASSUMPTIONS.concreteCementRatio /
                    concreteRatioTotal
                ) / ASSUMPTIONS.cementBagVolumeCft;

            const concreteSand =
                dryConcreteVolume *
                ASSUMPTIONS.concreteSandRatio /
                concreteRatioTotal;

            const concreteCrush =
                dryConcreteVolume *
                ASSUMPTIONS.concreteCrushRatio /
                concreteRatioTotal;

            const items = [];

            addMaterial(items, 'Bricks', bricks, 'Pcs');

            addMaterial(
                items,
                'Cement',
                masonryCementBags + concreteCementBags,
                'Bags'
            );

            addMaterial(
                items,
                'Sand',
                masonrySand + concreteSand,
                'Cft'
            );

            addMaterial(
                items,
                'Crush',
                concreteCrush,
                'Cft'
            );

            addMaterial(
                items,
                'Steel',
                slabSteelKg,
                'Kg'
            );

            generatedFloors.push({
                floorId,
                floorNumber: floor.FloorNumber,
                floorName: floor.FloorName,
                items
            });
        }

        // Do not save an empty BOQ.
        if (!generatedFloors.some(floor => floor.items.length > 0)) {
            throw new Error(
                'No measurable wall, slab, beam, or pillar quantities were found. Please complete the design dimensions first.'
            );
        }

        // Replace previous BOQ quantities with the newly
        // calculated values for both floors in one transaction.
        await transaction.request()
            .input('DesignID', sql.Int, designId)
            .query(`
                DELETE BI
                FROM DesignBOQItems BI
                INNER JOIN DesignFloors DF
                    ON DF.FloorID = BI.FloorID
                WHERE DF.DesignID = @DesignID
                  AND DF.FloorNumber IN (0, 1);
            `);

        for (const floor of generatedFloors) {
            for (const item of floor.items) {
                await transaction.request()
                    .input('FloorID', sql.Int, floor.floorId)
                    .input(
                        'MaterialName',
                        sql.NVarChar(100),
                        item.material
                    )
                    .input(
                        'RequiredQuantity',
                        sql.Decimal(14, 3),
                        item.quantity
                    )
                    .input(
                        'Unit',
                        sql.NVarChar(60),
                        item.unit
                    )
                    .query(`
                        INSERT INTO DesignBOQItems (
                            FloorID,
                            MaterialName,
                            RequiredQuantity,
                            Unit
                        )
                        VALUES (
                            @FloorID,
                            @MaterialName,
                            @RequiredQuantity,
                            @Unit
                        );
                    `);
            }
        }

        await transaction.commit();
        transaction = null;

        return res.status(200).json({
            success: true,
            message: 'Construction BOQ calculated successfully.',
            designId,
            boq: {
                groundFloor:
                    generatedFloors.find(f => f.floorNumber === 0)?.items || [],
                firstFloor:
                    generatedFloors.find(f => f.floorNumber === 1)?.items || []
            },
            assumptions: {
                brickSize: '9 x 4.5 x 3 inches (nominal)',
                bricksPerCft: ASSUMPTIONS.bricksPerCft,
                masonryMortar: '1:6',
                concreteMix: '1:2:4',
                cementBagWeight: '50 kg',
                cementBagVolume: '1.25 Cft',
                concreteDryFactor: ASSUMPTIONS.concreteDryFactor,
                concreteWastage: '3%',
                brickWastage: '5%',
                steelWastage: '5%',
                slabSteel: 'One mat, two directions'
            },
            exclusions: [
                'Beam and pillar reinforcement steel: reinforcement details are not stored.',
                'Staircase concrete: rise, tread, and waist-slab details are not stored.',
                'Slab extra top bars, negative bars, laps, and anchorage are not included.'
            ]
        });

    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error(
                    'Automatic BOQ rollback error:',
                    rollbackError
                );
            }
        }

        console.error('Calculate design BOQ error:', error);

        const validationMessages = [
            'Design not found or not available for editing.',
            'Both Ground Floor and First Floor must exist.',
            'No measurable wall, slab, beam, or pillar quantities were found. Please complete the design dimensions first.'
        ];

        if (validationMessages.includes(error.message)) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to calculate construction BOQ.'
        });
    }
};


// Get saved roof slab details for both floors of an architect's design
const getDesignRoofSlabs = async (req, res) => {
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

        const result = await pool.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    f.FloorID,
                    f.FloorName,
                    f.FloorNumber,

                    pd.Length AS DesignLength,
                    pd.Width AS DesignWidth,

                    rs.RoofSlabID,
                    rs.Length,
                    rs.Width,
                    rs.SteelDiameter,
                    rs.SlabThickness,
                    rs.SteelSpacing,
                    rs.CreatedAt,
                    rs.UpdatedAt

                FROM DesignFloors f

                INNER JOIN HouseDesigns hd
                    ON f.DesignID = hd.DesignID

                INNER JOIN PlotDimensions pd
                    ON hd.DimensionID = pd.DimensionID

                LEFT JOIN DesignRoofSlabs rs
                    ON f.FloorID = rs.FloorID

                WHERE
                    hd.DesignID = @DesignID
                    AND hd.ArchitectID = @ArchitectID
                    AND f.FloorNumber IN (0, 1)

                ORDER BY f.FloorNumber;
            `);

        const rows = result.recordset;

            if (rows.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Design floors not found.',
                });
            }

            const formatFloor = (floorNumber) => {
                const floor = rows.find(
                    (item) => item.FloorNumber === floorNumber
                );

                if (!floor) return null;

                return {
                    floorId: floor.FloorID,
                    floorName: floor.FloorName,
                    floorNumber: floor.FloorNumber,

                    // Use saved dimensions if available.
                    // Otherwise use the actual plot dimensions.
                    length: Number(
                        floor.Length ?? floor.DesignLength
                    ),

                    width: Number(
                        floor.Width ?? floor.DesignWidth
                    ),

                    steelDiameter: String(
                        floor.SteelDiameter ?? 16
                    ),

                    slabThickness: Number(
                        floor.SlabThickness ?? 5
                    ),

                    steelSpacing: Number(
                        floor.SteelSpacing ?? 6
                    ),

                    isSaved: floor.RoofSlabID !== null,
                };
            };

            return res.status(200).json({
                success: true,
                message: 'Roof slab details retrieved successfully.',
                designId: Number(designId),

                designDimensions: {
                    length: Number(rows[0].DesignLength),
                    width: Number(rows[0].DesignWidth),
                },

                roofSlab: {
                    groundFloor: formatFloor(0),
                    firstFloor: formatFloor(1),
                },
            });
          
    } catch (error) {
        console.error('Get design roof slabs error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve roof slab details.'
        });
    }
};


// Save or update roof slab details for both floors
const saveDesignRoofSlabs = async (req, res) => {
    let transaction;

    try {
        const designId = Number(req.params.designId);
        const { groundFloor, firstFloor } = req.body;

        if (!Number.isInteger(designId) || designId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design ID.'
            });
        }

        if (
            !groundFloor ||
            typeof groundFloor !== 'object' ||
            !firstFloor ||
            typeof firstFloor !== 'object'
        ) {
            return res.status(400).json({
                success: false,
                message: 'Ground Floor and First Floor slab details are required.'
            });
        }

        const validateSlab = (slab) => {
            const length = Number(slab.length);
            const width = Number(slab.width);
            const steelDiameter = Number(slab.steelDiameter);
            const slabThickness = Number(slab.slabThickness);
            const steelSpacing = Number(slab.steelSpacing);

            if (
                slab.length === '' || slab.length === null ||
                slab.width === '' || slab.width === null ||
                slab.slabThickness === '' || slab.slabThickness === null ||
                slab.steelSpacing === '' || slab.steelSpacing === null ||
                !Number.isFinite(length) || length <= 0 ||
                !Number.isFinite(width) || width <= 0 ||
                !Number.isInteger(steelDiameter) ||
                ![10, 12, 16, 20].includes(steelDiameter) ||
                !Number.isFinite(slabThickness) ||
                slabThickness <= 0 || slabThickness > 24 ||
                !Number.isFinite(steelSpacing) ||
                steelSpacing <= 0 || steelSpacing > 24
            ) {
                return null;
            }

            return {
                length,
                width,
                steelDiameter,
                slabThickness,
                steelSpacing
            };
        };

        const normalizedSlabs = [
            {
                floorNumber: 0,
                data: validateSlab(groundFloor)
            },
            {
                floorNumber: 1,
                data: validateSlab(firstFloor)
            }
        ];

        if (normalizedSlabs.some(item => !item.data)) {
            return res.status(400).json({
                success: false,
                message: 'Enter valid dimensions, steel diameter, slab thickness, and steel spacing for both floors.'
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

        transaction = new sql.Transaction(pool);

        await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

        // Verify ownership, unpublished status, and both floor records.
        const floorsResult = await transaction.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    f.FloorID,
                    f.FloorName,
                    f.FloorNumber
                FROM DesignFloors f WITH (UPDLOCK, HOLDLOCK)
                INNER JOIN HouseDesigns hd
                    ON f.DesignID = hd.DesignID
                WHERE hd.DesignID = @DesignID
                  AND hd.ArchitectID = @ArchitectID
                  AND hd.IsPublished = 0
                  AND f.FloorNumber IN (0, 1);
            `);

        const floors = floorsResult.recordset;

        const groundFloorRecord = floors.find(
            floor => floor.FloorNumber === 0
        );

        const firstFloorRecord = floors.find(
            floor => floor.FloorNumber === 1
        );

        if (!groundFloorRecord || !firstFloorRecord) {
            await transaction.rollback();
            transaction = null;

            return res.status(400).json({
                success: false,
                message: 'Both Ground Floor and First Floor must exist in your unpublished design.'
            });
        }

        // Update existing slab records or insert new ones.
        for (const item of normalizedSlabs) {
            const floor = item.floorNumber === 0
                ? groundFloorRecord
                : firstFloorRecord;

            const slab = item.data;

            const updateResult = await transaction.request()
                .input('FloorID', sql.Int, floor.FloorID)
                .input('Length', sql.Decimal(10, 2), slab.length)
                .input('Width', sql.Decimal(10, 2), slab.width)
                .input('SteelDiameter', sql.Int, slab.steelDiameter)
                .input('SlabThickness', sql.Decimal(5, 2), slab.slabThickness)
                .input('SteelSpacing', sql.Decimal(5, 2), slab.steelSpacing)
                .query(`
                    UPDATE DesignRoofSlabs
                    SET
                        Length = @Length,
                        Width = @Width,
                        SteelDiameter = @SteelDiameter,
                        SlabThickness = @SlabThickness,
                        SteelSpacing = @SteelSpacing,
                        UpdatedAt = GETDATE()
                    WHERE FloorID = @FloorID;

                    SELECT @@ROWCOUNT AS RowsUpdated;
                `);

            if (updateResult.recordset[0].RowsUpdated === 0) {
                await transaction.request()
                    .input('FloorID', sql.Int, floor.FloorID)
                    .input('Length', sql.Decimal(10, 2), slab.length)
                    .input('Width', sql.Decimal(10, 2), slab.width)
                    .input('SteelDiameter', sql.Int, slab.steelDiameter)
                    .input('SlabThickness', sql.Decimal(5, 2), slab.slabThickness)
                    .input('SteelSpacing', sql.Decimal(5, 2), slab.steelSpacing)
                    .query(`
                        INSERT INTO DesignRoofSlabs (
                            FloorID,
                            Length,
                            Width,
                            SteelDiameter,
                            SlabThickness,
                            SteelSpacing
                        )
                        VALUES (
                            @FloorID,
                            @Length,
                            @Width,
                            @SteelDiameter,
                            @SlabThickness,
                            @SteelSpacing
                        );
                    `);
            }
        }

        await transaction.commit();
        transaction = null;

        return res.status(200).json({
            success: true,
            message: 'Ground Floor and First Floor roof slab details saved successfully.',
            designId
        });

    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error('Roof slab transaction rollback error:', rollbackError);
            }
        }

        console.error('Save design roof slabs error:', error);

        if (error.number >= 50000 && error.number <= 59999) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to save roof slab details. Please try again.'
        });
    }
};


// Download an uploaded design file
const downloadDesignFile = async (req, res) => {
    try {
        const fileId = Number(req.params.fileId);

        if (!Number.isInteger(fileId) || fileId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid file ID.'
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

        const result = await pool.request()
            .input('FileID', sql.Int, fileId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    df.FileID,
                    df.FileName,
                    df.FileType,
                    df.FileData,
                    df.FilePurpose,
                    df.FloorNumber
                FROM DesignFiles df
                INNER JOIN HouseDesigns hd
                    ON df.DesignID = hd.DesignID
                WHERE df.FileID = @FileID
                  AND hd.ArchitectID = @ArchitectID
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'File not found or you are not authorized to access it.'
            });
        }

        const file = result.recordset[0];
        const isInline = req.query.inline === 'true';

        // Only allow inline display for image files.
        if (isInline && !String(file.FileType).toLowerCase().startsWith('image/')) {
            return res.status(400).json({
                success: false,
                message: 'Only image files can be displayed inline.'
            });
        }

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
        console.error('Download design file error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve design file.'
        });
    }
};

const getPlotOptions = async (req, res) => {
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
            FROM PlotSizes ps
            INNER JOIN PlotDimensions pd
                ON ps.PlotSizeID = pd.PlotSizeID
            ORDER BY
                ps.PlotSizeID,
                pd.DimensionID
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
        console.error('Get plot options error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve plot sizes and dimensions.',
        });
    }
};

// Update an existing room
const updateDesignRoom = async (req, res) => {
    try {
        const roomId = Number(req.params.roomId);
        const {
            roomName,
            length,
            width,
            roomType,
            floorId
        } = req.body;

        if (!Number.isInteger(roomId) || roomId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid room ID.'
            });
        }

        // Optional floor check for compatibility with existing callers.
        // First Floor and Ground Floor pages should send floorId.
        let requestedFloorId = null;

        if (
            floorId !== undefined &&
            floorId !== null &&
            floorId !== ''
        ) {
            requestedFloorId = Number(floorId);

            if (
                !Number.isInteger(requestedFloorId) ||
                requestedFloorId <= 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid floor ID.'
                });
            }
        }

        if (
            typeof roomName !== 'string' ||
            !roomName.trim() ||
            typeof roomType !== 'string' ||
            !roomType.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: 'Room name and room type are required.'
            });
        }

        const roomLength = Number(length);
        const roomWidth = Number(width);

        if (
            !Number.isFinite(roomLength) || roomLength <= 0 ||
            !Number.isFinite(roomWidth) || roomWidth <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Room length and width must be positive numbers.'
            });
        }

        if (
            roomName.trim().length > 100 ||
            roomType.trim().length > 50
        ) {
            return res.status(400).json({
                success: false,
                message: 'Room name or room type exceeds the allowed length.'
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

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('RoomID', sql.Int, roomId)
            .input('FloorID', sql.Int, requestedFloorId)
            .input('RoomName', sql.NVarChar(100), roomName.trim())
            .input('Length', sql.Decimal(8, 2), roomLength)
            .input('Width', sql.Decimal(8, 2), roomWidth)
            .input('RoomType', sql.NVarChar(50), roomType.trim())
            .query(`
                IF NOT EXISTS (
                    SELECT 1
                    FROM DesignRooms DR
                    INNER JOIN DesignFloors DF
                        ON DR.FloorID = DF.FloorID
                    INNER JOIN HouseDesigns HD
                        ON DF.DesignID = HD.DesignID
                    WHERE DR.RoomID = @RoomID
                      AND HD.ArchitectID = @ArchitectID
                      AND HD.IsPublished = 0
                      AND (
                            @FloorID IS NULL
                            OR DF.FloorID = @FloorID
                      )
                )
                    THROW 50034,
                    'Room not found, not owned by this architect, floor mismatch, or design is published.', 1;

                IF NULLIF(LTRIM(RTRIM(@RoomName)), '') IS NULL
                    THROW 50035, 'Room name is required.', 1;

                IF @Length <= 0 OR @Width <= 0
                    THROW 50036, 'Room dimensions must be greater than zero.', 1;

                IF NULLIF(LTRIM(RTRIM(@RoomType)), '') IS NULL
                    THROW 50037, 'Room type is required.', 1;

                UPDATE DesignRooms
                SET
                    RoomName = @RoomName,
                    Length = @Length,
                    Width = @Width,
                    RoomType = @RoomType
                WHERE RoomID = @RoomID
                  AND (
                        @FloorID IS NULL
                        OR FloorID = @FloorID
                  );

                SELECT
                    RoomID,
                    FloorID,
                    RoomName,
                    Length,
                    Width,
                    RoomType,
                    'Room updated successfully.' AS Message
                FROM DesignRooms
                WHERE RoomID = @RoomID;
            `);

        return res.status(200).json({
            success: true,
            message: result.recordset?.[0]?.Message ||
                'Room updated successfully.',
            room: result.recordset?.[0] || null
        });

    } catch (error) {
        console.error('Update design room error:', error);

        if (error.number >= 50000 && error.number <= 59999) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to update room.'
        });
    }
};
// Update an existing wall
const updateDesignWall = async (req, res) => {
    try {
        const wallId = Number(req.params.wallId);

        const {
            length,
            height,
            thickness,
            floorId
        } = req.body;

        const hasWallName =
            Object.prototype.hasOwnProperty.call(
                req.body,
                'wallName'
            );

        // 1. Validate wall ID
        if (!Number.isInteger(wallId) || wallId <= 0) {
            return res.status(400).json({
                message: 'Invalid wall ID.'
            });
        }

        // 2. Validate optional floor ID
        let requestedFloorId = null;

        if (
            floorId !== undefined &&
            floorId !== null &&
            floorId !== ''
        ) {
            requestedFloorId = Number(floorId);

            if (
                !Number.isInteger(requestedFloorId) ||
                requestedFloorId <= 0
            ) {
                return res.status(400).json({
                    message: 'Invalid floor ID.'
                });
            }
        }

        // 3. Validate dimensions
        const wallLength = Number(length);
        const wallHeight = Number(height);
        const wallThickness = Number(thickness);

        if (
            !Number.isFinite(wallLength) ||
            wallLength <= 0 ||
            !Number.isFinite(wallHeight) ||
            wallHeight <= 0
        ) {
            return res.status(400).json({
                message:
                    'Wall length and height must be greater than zero.'
            });
        }

        if (![9, 4.5].includes(wallThickness)) {
            return res.status(400).json({
                message:
                    'Normal wall thickness must be either 9 or 4.5 inches.'
            });
        }

        if (
            hasWallName &&
            req.body.wallName !== null &&
            String(req.body.wallName).length > 100
        ) {
            return res.status(400).json({
                message: 'Wall name cannot exceed 100 characters.'
            });
        }

        // 4. Verify architect
        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        // 5. Verify wall ownership
        const wallResult = await pool.request()
            .input('wallId', sql.Int, wallId)
            .input('architectId', sql.Int, architectId)
            .input('floorId', sql.Int, requestedFloorId)
            .query(`
                SELECT
                    DW.WallID,
                    DW.FloorID,
                    DW.WallName,
                    DW.Length,
                    DW.Height,
                    DW.Thickness,
                    DW.SharedThickness
                FROM dbo.DesignWalls DW
                INNER JOIN dbo.DesignFloors DF
                    ON DF.FloorID = DW.FloorID
                INNER JOIN dbo.HouseDesigns HD
                    ON HD.DesignID = DF.DesignID
                WHERE DW.WallID = @wallId
                  AND HD.ArchitectID = @architectId
                  AND HD.IsPublished = 0
                  AND (
                        @floorId IS NULL
                        OR DW.FloorID = @floorId
                  )
            `);

        if (!wallResult.recordset.length) {
            return res.status(404).json({
                message:
                    'Wall not found, not authorized, or the wall does not belong to the requested floor.'
            });
        }

        const existingWall = wallResult.recordset[0];

        // 6. Preserve or validate shared thickness
        let sharedWallThickness = existingWall.SharedThickness;

        if (
            Object.prototype.hasOwnProperty.call(
                req.body,
                'sharedThickness'
            )
        ) {
            const rawSharedThickness = req.body.sharedThickness;

            sharedWallThickness =
                rawSharedThickness === null ||
                rawSharedThickness === undefined ||
                rawSharedThickness === ''
                    ? null
                    : Number(rawSharedThickness);

            if (
                sharedWallThickness !== null &&
                ![9, 4.5].includes(sharedWallThickness)
            ) {
                return res.status(400).json({
                    message:
                        'Shared wall thickness must be either 9 or 4.5 inches.'
                });
            }
        }

        // 7. Validate existing openings against new dimensions
        const openingResult = await pool.request()
            .input('wallId', sql.Int, wallId)
            .query(`
                SELECT
                    OpeningID,
                    OpeningName,
                    Width,
                    Height
                FROM dbo.DesignOpenings
                WHERE WallID = @wallId
            `);

        for (const opening of openingResult.recordset) {
            const openingWidth = Number(opening.Width);
            const openingHeight = Number(opening.Height);

            if (
                !Number.isFinite(openingWidth) ||
                openingWidth <= 0 ||
                !Number.isFinite(openingHeight) ||
                openingHeight <= 0 ||
                openingWidth > wallLength ||
                openingHeight > wallHeight
            ) {
                return res.status(400).json({
                    message:
                        `The updated wall dimensions do not accommodate ` +
                        `${opening.OpeningName || 'an existing opening'}. ` +
                        'Resize or remove that opening before updating the wall.'
                });
            }
        }

        // 8. Load all shared connection lengths for this physical wall.
        // Room1SharedLength belongs to Wall1ID.
        // Room2SharedLength belongs to Wall2ID.
        const sharedResult = await pool.request()
            .input('wallId', sql.Int, wallId)
            .query(`
                SELECT
                    Room1SharedLength AS SharedLength
                FROM dbo.DesignSharedWallConnections
                WHERE Wall1ID = @wallId

                UNION ALL

                SELECT
                    Room2SharedLength AS SharedLength
                FROM dbo.DesignSharedWallConnections
                WHERE Wall2ID = @wallId
            `);

        const sharedLengths = sharedResult.recordset.map(row =>
            row.SharedLength === null
                ? null
                : Number(row.SharedLength)
        );

        const fullWallConnectionCount = sharedLengths.filter(
            value => value === null
        ).length;

        const partialSharedLengths = sharedLengths.filter(
            value => value !== null
        );

        // 9. Validate partial shared lengths
        let totalSharedLength = 0;

        for (const sharedLength of partialSharedLengths) {
            if (
                !Number.isFinite(sharedLength) ||
                sharedLength <= 0
            ) {
                return res.status(400).json({
                    message:
                        'An existing shared-wall connection has an invalid shared length. Correct it before updating the wall.'
                });
            }

            totalSharedLength += sharedLength;
        }

        // A NULL length represents full-wall sharing.
        // A physical wall cannot simultaneously have multiple
        // full-wall connections or a full-wall and partial connection.
        if (
            fullWallConnectionCount > 1 ||
            (
                fullWallConnectionCount > 0 &&
                partialSharedLengths.length > 0
            )
        ) {
            return res.status(400).json({
                message:
                    'This wall has conflicting full-wall and partial-segment connections. Correct its shared-wall connections before updating the wall.'
            });
        }

        if (totalSharedLength > wallLength + 0.001) {
            return res.status(400).json({
                message:
                    `The updated wall length is too short. Its shared segments total ` +
                    `${totalSharedLength.toFixed(2)} ft, but the new wall length is ` +
                    `${wallLength.toFixed(2)} ft. Adjust the shared lengths first.`,
                totalSharedLength: Number(
                    totalSharedLength.toFixed(2)
                ),
                newWallLength: wallLength
            });
        }

        // 10. Validate existing beams against new wall length
        const beamResult = await pool.request()
            .input('wallId', sql.Int, wallId)
            .query(`
                SELECT
                    BeamID,
                    StartPosition,
                    EndPosition
                FROM dbo.DesignBeams
                WHERE WallID = @wallId
            `);

        for (const beam of beamResult.recordset) {
            const start = Number(beam.StartPosition);
            const end = Number(beam.EndPosition);

            if (
                !Number.isFinite(start) ||
                !Number.isFinite(end) ||
                start < 0 ||
                end <= start ||
                end > wallLength
            ) {
                return res.status(400).json({
                    message:
                        'The updated wall length does not accommodate an existing beam. Adjust or remove the beam first.'
                });
            }
        }

        // 11. Preserve the existing name unless a new one was supplied
        const finalWallName = hasWallName
            ? (
                req.body.wallName === null ||
                String(req.body.wallName).trim() === ''
                    ? null
                    : String(req.body.wallName).trim()
            )
            : existingWall.WallName;

        // 12. Update the physical wall
        const result = await pool.request()
            .input('wallId', sql.Int, wallId)
            .input('floorId', sql.Int, requestedFloorId)
            .input(
                'wallName',
                sql.NVarChar(200),
                finalWallName
            )
            .input('length', sql.Decimal(8, 2), wallLength)
            .input('height', sql.Decimal(8, 2), wallHeight)
            .input('thickness', sql.Decimal(5, 2), wallThickness)
            .input(
                'sharedThickness',
                sql.Decimal(5, 2),
                sharedWallThickness
            )
            .query(`
                UPDATE dbo.DesignWalls
                SET
                    WallName = @wallName,
                    Length = @length,
                    Height = @height,
                    Thickness = @thickness,
                    SharedThickness = @sharedThickness
                OUTPUT INSERTED.*
                WHERE WallID = @wallId
                  AND (
                        @floorId IS NULL
                        OR FloorID = @floorId
                  )
            `);

        if (!result.recordset.length) {
            return res.status(404).json({
                message: 'Wall was not updated.'
            });
        }

        return res.status(200).json({
            message: 'Wall updated successfully.',
            wall: result.recordset[0]
        });

    } catch (error) {
        console.error('updateDesignWall error:', error);

        return res.status(500).json({
            message: 'Unable to update wall.',
            error: error.message
        });
    }
};
// Update an existing door or window

const updateDesignOpening = async (req, res) => {
    try {
        const openingId = Number(req.params.openingId);

        const {
            openingType,
            openingName,
            width,
            height,
            position,
            wallId: requestedWallId
        } = req.body;

        if (!Number.isInteger(openingId) || openingId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid opening ID.'
            });
        }

        if (!['Door', 'Window'].includes(openingType)) {
            return res.status(400).json({
                success: false,
                message: 'Opening type must be Door or Window.'
            });
        }

        const openingWidth = Number(width);
        const openingHeight = Number(height);
        const openingPosition = Number(position);

        if (
            !Number.isFinite(openingWidth) ||
            openingWidth <= 0 ||
            !Number.isFinite(openingHeight) ||
            openingHeight <= 0 ||
            !Number.isFinite(openingPosition) ||
            openingPosition < 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Opening dimensions or position are invalid.'
            });
        }

        if (
            openingName !== undefined &&
            openingName !== null &&
            (
                typeof openingName !== 'string' ||
                openingName.trim().length > 100
            )
        ) {
            return res.status(400).json({
                success: false,
                message: 'Opening name cannot exceed 100 characters.'
            });
        }

        const hasRequestedWall =
            Object.prototype.hasOwnProperty.call(
                req.body,
                'wallId'
            );

        let targetWallId = null;

        if (hasRequestedWall) {
            targetWallId = Number(requestedWallId);

            if (
                !Number.isInteger(targetWallId) ||
                targetWallId <= 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid target wall ID.'
                });
            }
        }

        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        // Verify the opening belongs to this architect's
        // unpublished design and retrieve its current wall and floor.
        const openingResult = await pool.request()
            .input('OpeningID', sql.Int, openingId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    O.OpeningID,
                    O.WallID,
                    W.Length,
                    W.Height,
                    W.FloorID
                FROM DesignOpenings O
                INNER JOIN DesignWalls W
                    ON O.WallID = W.WallID
                INNER JOIN DesignFloors F
                    ON W.FloorID = F.FloorID
                INNER JOIN HouseDesigns HD
                    ON F.DesignID = HD.DesignID
                WHERE O.OpeningID = @OpeningID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (openingResult.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message:
                    'Opening not found, not owned by this architect, or design is published.'
            });
        }

        const opening = openingResult.recordset[0];

        const currentWallId = Number(opening.WallID);

        // If wallId is not supplied, retain the current wall.
        const finalWallId = hasRequestedWall
            ? targetWallId
            : currentWallId;

        let targetWall = opening;

        // A door or window can only be moved to another wall
        // on the same floor and in the architect's unpublished design.
        if (finalWallId !== currentWallId) {
            const targetWallResult = await pool.request()
                .input('WallID', sql.Int, finalWallId)
                .input('FloorID', sql.Int, opening.FloorID)
                .input('ArchitectID', sql.Int, architectId)
                .query(`
                    SELECT
                        W.WallID,
                        W.Length,
                        W.Height,
                        W.FloorID
                    FROM DesignWalls W
                    INNER JOIN DesignFloors F
                        ON W.FloorID = F.FloorID
                    INNER JOIN HouseDesigns HD
                        ON F.DesignID = HD.DesignID
                    WHERE W.WallID = @WallID
                      AND W.FloorID = @FloorID
                      AND HD.ArchitectID = @ArchitectID
                      AND HD.IsPublished = 0
                `);

            if (targetWallResult.recordset.length === 0) {
                return res.status(400).json({
                    success: false,
                    message:
                        'Target wall must belong to the same floor and an unpublished design owned by this architect.'
                });
            }

            targetWall = targetWallResult.recordset[0];
        }

        // Validate dimensions only.
        // No position-based overlap or opening-placement validation.
        if (openingWidth > Number(targetWall.Length) + 0.001) {
            return res.status(400).json({
                success: false,
                message: 'Opening width cannot exceed wall length.'
            });
        }

        if (openingHeight > Number(targetWall.Height)) {
            return res.status(400).json({
                success: false,
                message: 'Opening exceeds the target wall height.'
            });
        }

        const updateResult = await pool.request()
            .input('OpeningID', sql.Int, openingId)
            .input('WallID', sql.Int, finalWallId)
            .input('OpeningType', sql.NVarChar(30), openingType)
            .input(
                'OpeningName',
                sql.NVarChar(100),
                openingName?.trim() || null
            )
            .input('Width', sql.Decimal(8, 2), openingWidth)
            .input('Height', sql.Decimal(8, 2), openingHeight)
            .input('Position', sql.Decimal(8, 2), openingPosition)
            .query(`
                UPDATE DesignOpenings
                SET
                    WallID = @WallID,
                    OpeningType = @OpeningType,
                    OpeningName = @OpeningName,
                    Width = @Width,
                    Height = @Height,
                    Position = @Position
                OUTPUT INSERTED.*
                WHERE OpeningID = @OpeningID
            `);

        if (!updateResult.recordset.length) {
            return res.status(404).json({
                success: false,
                message: 'Opening was not updated.'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Door or window updated successfully.',
            opening: updateResult.recordset[0]
        });

    } catch (error) {
        console.error('Update design opening error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to update door or window.'
        });
    }
};

const deleteDesignOpening = async (req, res) => {
    try {
        const openingId = Number(req.params.openingId);

        if (!Number.isInteger(openingId) || openingId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid opening ID.'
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

        const ownershipResult = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('OpeningID', sql.Int, openingId)
            .query(`
                SELECT O.OpeningID
                FROM DesignOpenings O
                INNER JOIN DesignWalls W
                    ON O.WallID = W.WallID
                INNER JOIN DesignFloors F
                    ON W.FloorID = F.FloorID
                INNER JOIN HouseDesigns HD
                    ON F.DesignID = HD.DesignID
                WHERE O.OpeningID = @OpeningID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (ownershipResult.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Opening not found, not owned by this architect, or design is published.'
            });
        }

        await pool.request()
            .input('OpeningID', sql.Int, openingId)
            .query(`
                DELETE FROM DesignOpenings
                WHERE OpeningID = @OpeningID
            `);

        return res.status(200).json({
            success: true,
            message: 'Opening deleted successfully.',
            openingId
        });

    } catch (error) {
        console.error('Delete design opening error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to delete door or window.'
        });
    }
};

// Remove an existing room-wall relationship

const synchronizeDesignRooms = async (req, res) => {
    let transaction;

    try {
        const designId = Number(req.params.designId);
        const { floors } = req.body;

        if (!Number.isInteger(designId) || designId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design ID.'
            });
        }

        if (!Array.isArray(floors) || floors.length !== 2) {
            return res.status(400).json({
                success: false,
                message: 'Ground Floor and First Floor data are required.'
            });
        }

        const validFloors = floors.every(floor =>
            Number.isInteger(Number(floor.floorId)) &&
            Number(floor.floorId) > 0 &&
            [0, 1].includes(Number(floor.floorNumber)) &&
            Array.isArray(floor.spaces) &&
            floor.spaces.every(space =>
                typeof space.label === 'string' &&
                space.label.trim().length > 0 &&
                space.label.trim().length <= 50 &&
                Number.isInteger(Number(space.count)) &&
                Number(space.count) >= 0 &&
                Number(space.count) <= 50
            )
        );

        if (!validFloors) {
            return res.status(400).json({
                success: false,
                message: 'Invalid floor or room category information.'
            });
        }

        const floorNumbers = floors.map(floor =>
            Number(floor.floorNumber)
        );

        const floorIds = floors.map(floor =>
            Number(floor.floorId)
        );

        if (
            new Set(floorNumbers).size !== 2 ||
            !floorNumbers.includes(0) ||
            !floorNumbers.includes(1)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Both floors must be provided separately.'
            });
        }

        if (new Set(floorIds).size !== 2) {
            return res.status(400).json({
                success: false,
                message: 'Ground Floor and First Floor must have different IDs.'
            });
        }

        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const normalizedFloors = floors.map(floor => ({
            floorId: Number(floor.floorId),
            floorNumber: Number(floor.floorNumber),
            spaces: floor.spaces.map(space => ({
                label: space.label.trim(),
                count: Number(space.count)
            }))
        }));

        const canonicalize = (label) => {
            const value = label.trim().toLowerCase();

            if (['rooms', 'room', 'bedrooms', 'bedroom'].includes(value)) {
                return 'Bedroom';
            }

            if (['bathrooms', 'bathroom'].includes(value)) {
                return 'Bathroom';
            }

            if (['living lounge', 'living', 'lounge'].includes(value)) {
                return 'Living';
            }

            if (value === 'kitchen') {
                return 'Kitchen';
            }

            if (value === 'store room') {
                return 'Store Room';
            }

            return label.trim();
        };

        const getRoomName = (canonicalType, displayLabel, number) => {
            let name;

            switch (canonicalType) {
                case 'Bedroom':
                    name = 'Bedroom';
                    break;
                case 'Bathroom':
                    name = 'Bathroom';
                    break;
                case 'Living':
                    name = 'Living Lounge';
                    break;
                default:
                    name = displayLabel;
            }

            return `${name} ${number}`;
        };

        const getDefaultDimensions = (canonicalType) => {
            switch (canonicalType) {
                case 'Bedroom':
                    return { length: 12, width: 12 };
                case 'Bathroom':
                    return { length: 5, width: 8 };
                case 'Kitchen':
                    return { length: 8, width: 10 };
                case 'Living':
                    return { length: 12, width: 12 };
                default:
                    return { length: 12, width: 12 };
            }
        };

        // Prepare and validate requested categories.
        const targets = [];

        for (const floor of normalizedFloors) {
            const categoryNames = new Set();
            let totalRooms = 0;

            for (const space of floor.spaces) {
                const canonicalType = canonicalize(space.label);

                if (categoryNames.has(canonicalType)) {
                    return res.status(400).json({
                        success: false,
                        message: 'Duplicate room categories are not allowed.'
                    });
                }

                categoryNames.add(canonicalType);
                totalRooms += space.count;

                targets.push({
                    floorId: floor.floorId,
                    floorNumber: floor.floorNumber,
                    displayLabel: space.label,
                    canonicalType,
                    requestedCount: space.count
                });
            }

            if (totalRooms > 100) {
                return res.status(400).json({
                    success: false,
                    message: 'A floor cannot contain more than 100 rooms.'
                });
            }
        }

        const pool = await poolPromise;
        transaction = new sql.Transaction(pool);

        await transaction.begin();

        const request = () => new sql.Request(transaction);

        // Lock and verify the design.
        const designResult = await request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DesignID, IsPublished
                FROM dbo.HouseDesigns WITH (UPDLOCK, HOLDLOCK)
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID;
            `);

        if (!designResult.recordset.length) {
            throw new Error(
                'Design not found or you are not authorized to modify it.'
            );
        }

        if (designResult.recordset[0].IsPublished) {
            throw new Error('Published designs cannot be modified.');
        }

        // Verify both floor IDs belong to this design.
        const floorCheck = await request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT FloorID, FloorNumber
                FROM dbo.DesignFloors
                WHERE DesignID = @DesignID
                  AND FloorNumber IN (0, 1);
            `);

        const actualFloors = floorCheck.recordset;

        if (
            actualFloors.length !== 2 ||
            normalizedFloors.some(inputFloor =>
                !actualFloors.some(actualFloor =>
                    actualFloor.FloorID === inputFloor.floorId &&
                    actualFloor.FloorNumber === inputFloor.floorNumber
                )
            )
        ) {
            throw new Error(
                'One or more floor IDs do not belong to this design.'
            );
        }

        // Load all existing rooms for both floors.
        const roomsResult = await request()
            .input('FloorID1', sql.Int, floorIds[0])
            .input('FloorID2', sql.Int, floorIds[1])
            .query(`
                SELECT
                    RoomID,
                    FloorID,
                    RoomName,
                    RoomType
                FROM dbo.DesignRooms
                WHERE FloorID IN (@FloorID1, @FloorID2);
            `);

        const existingRooms = roomsResult.recordset;

        // Add existing categories omitted by the frontend with target count 0.
        for (const room of existingRooms) {
            const canonicalType = canonicalize(room.RoomType || '');

            const alreadyExists = targets.some(target =>
                target.floorId === room.FloorID &&
                target.canonicalType === canonicalType
            );

            if (!alreadyExists) {
                targets.push({
                    floorId: room.FloorID,
                    floorNumber: normalizedFloors.find(
                        floor => floor.floorId === room.FloorID
                    ).floorNumber,
                    displayLabel:
                        canonicalType === 'Living'
                            ? 'Living Lounge'
                            : canonicalType,
                    canonicalType,
                    requestedCount: 0
                });
            }
        }

        // Synchronize each category.
        for (const target of targets) {
            const categoryRooms = existingRooms.filter(room =>
                room.FloorID === target.floorId &&
                canonicalize(room.RoomType || '') === target.canonicalType
            );

            const currentCount = categoryRooms.length;
            const difference = target.requestedCount - currentCount;

            // Remove surplus rooms.
            if (difference < 0) {
                const roomsToDelete = categoryRooms
                    .sort((a, b) => b.RoomID - a.RoomID)
                    .slice(0, Math.abs(difference));

                for (const room of roomsToDelete) {
                    const projectCheck = await request()
                        .input('RoomID', sql.Int, room.RoomID)
                        .query(`
                            SELECT TOP 1 OriginalRoomID
                            FROM dbo.ProjectRooms
                            WHERE OriginalRoomID = @RoomID;
                        `);

                    if (projectCheck.recordset.length) {
                        throw new Error(
                            'The room count cannot be reduced because some existing rooms are used in customer projects.'
                        );
                    }

                    await request()
                        .input('RoomID', sql.Int, room.RoomID)
                        .query(`
                            DELETE FROM dbo.DesignRoomWalls
                            WHERE RoomID = @RoomID;

                            DELETE FROM dbo.DesignRooms
                            WHERE RoomID = @RoomID;
                        `);
                }
            }

            // Add missing rooms.
            if (difference > 0) {
                const dimensions = getDefaultDimensions(
                    target.canonicalType
                );

                for (
                    let number = currentCount + 1;
                    number <= target.requestedCount;
                    number++
                ) {
                    await request()
                        .input('FloorID', sql.Int, target.floorId)
                        .input(
                            'RoomName',
                            sql.NVarChar(100),
                            getRoomName(
                                target.canonicalType,
                                target.displayLabel,
                                number
                            )
                        )
                        .input('Length', sql.Decimal(8, 2), dimensions.length)
                        .input('Width', sql.Decimal(8, 2), dimensions.width)
                        .input(
                            'RoomType',
                            sql.NVarChar(50),
                            target.canonicalType
                        )
                        .query(`
                            INSERT INTO dbo.DesignRooms
                            (
                                FloorID,
                                RoomName,
                                Length,
                                Width,
                                RoomType
                            )
                            VALUES
                            (
                                @FloorID,
                                @RoomName,
                                @Length,
                                @Width,
                                @RoomType
                            );
                        `);
                }
            }
        }

        await transaction.commit();

        return res.status(200).json({
            success: true,
            message: 'Ground Floor and First Floor room counts synchronized successfully.',
            designId
        });

    } catch (error) {
        if (transaction && transaction._aborted !== true) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error('Room synchronization rollback error:', rollbackError);
            }
        }

        console.error('Synchronize design rooms error:', error);

        const validationMessages = [
            'Design not found or you are not authorized to modify it.',
            'Published designs cannot be modified.',
            'One or more floor IDs do not belong to this design.',
            'The room count cannot be reduced because some existing rooms are used in customer projects.'
        ];

        if (
            error.number >= 50000 &&
            error.number <= 59999 ||
            validationMessages.includes(error.message)
        ) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to synchronize room counts. Please try again.'
        });
    }
};

const saveDesignBOQBothFloors = async (req, res) => {
    let transaction;

    try {
        const designId = parseInt(req.params.designId, 10);

        if (!Number.isInteger(designId) || designId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design ID.',
            });
        }

        const { groundFloor, firstFloor } = req.body;

        if (!Array.isArray(groundFloor) || !Array.isArray(firstFloor)) {
            return res.status(400).json({
                success: false,
                message: 'Ground floor and first floor BOQ items must be arrays.',
            });
        }

        const normalizeItems = (items, floorName) => {
            const normalized = [];

            for (const item of items) {
                const quantityValue = String(item.quantity ?? '').trim();

                if (quantityValue === '') {
                    continue;
                }

                const material = String(item.material ?? '').trim();
                const unit = String(item.unit ?? '').trim();
                const quantity = Number(quantityValue);

                if (!material || !unit) {
                    throw new Error(
                        `${floorName}: Material and unit are required when a quantity is entered.`
                    );
                }

                if (!Number.isFinite(quantity) || quantity <= 0) {
                    throw new Error(
                        `${floorName}: Quantity for ${material} must be greater than zero.`
                    );
                }

                if (!/^\d+(\.\d{1,3})?$/.test(quantityValue)) {
                    throw new Error(
                        `${floorName}: Quantity for ${material} can have a maximum of 3 decimal places.`
                    );
                }

                normalized.push({
                    material,
                    quantity,
                    unit,
                });
            }

            const materialNames = normalized.map(item =>
                item.material.toLowerCase()
            );

            if (new Set(materialNames).size !== materialNames.length) {
                throw new Error(
                    `${floorName}: Duplicate material names are not allowed.`
                );
            }

            return normalized;
        };

        let normalizedGroundFloor;
        let normalizedFirstFloor;

        try {
            normalizedGroundFloor = normalizeItems(
                groundFloor,
                'Ground Floor'
            );

            normalizedFirstFloor = normalizeItems(
                firstFloor,
                'First Floor'
            );
        } catch (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError.message,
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
        transaction = new sql.Transaction(pool);

        await transaction.begin();

        const request = () => new sql.Request(transaction);

        // Verify the design belongs to this architect and is unpublished.
        const designResult = await request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DesignID
                FROM dbo.HouseDesigns WITH (UPDLOCK, HOLDLOCK)
                WHERE DesignID = @DesignID
                  AND ArchitectID = @ArchitectID
                  AND IsPublished = 0;
            `);

        if (!designResult.recordset.length) {
            throw new Error(
                'Design not found or unavailable for editing.'
            );
        }

        // Retrieve both floor IDs.
        const floorResult = await request()
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT FloorID, FloorNumber
                FROM dbo.DesignFloors WITH (UPDLOCK, HOLDLOCK)
                WHERE DesignID = @DesignID
                  AND FloorNumber IN (0, 1);
            `);

        const groundFloorRecord = floorResult.recordset.find(
            floor => floor.FloorNumber === 0
        );

        const firstFloorRecord = floorResult.recordset.find(
            floor => floor.FloorNumber === 1
        );

        if (!groundFloorRecord || !firstFloorRecord) {
            throw new Error('Both design floors must exist.');
        }

        const groundFloorId = groundFloorRecord.FloorID;
        const firstFloorId = firstFloorRecord.FloorID;

        // Remove previous BOQ records from both floors.
        await request()
            .input('GroundFloorID', sql.Int, groundFloorId)
            .input('FirstFloorID', sql.Int, firstFloorId)
            .query(`
                DELETE FROM dbo.DesignBOQItems
                WHERE FloorID IN (
                    @GroundFloorID,
                    @FirstFloorID
                );
            `);

        // Insert Ground Floor BOQ items.
        for (const item of normalizedGroundFloor) {
            await request()
                .input('FloorID', sql.Int, groundFloorId)
                .input('MaterialName', sql.NVarChar(100), item.material)
                .input(
                    'RequiredQuantity',
                    sql.Decimal(14, 3),
                    item.quantity
                )
                .input('Unit', sql.NVarChar(60), item.unit)
                .query(`
                    INSERT INTO dbo.DesignBOQItems
                    (
                        FloorID,
                        MaterialName,
                        RequiredQuantity,
                        Unit
                    )
                    VALUES
                    (
                        @FloorID,
                        @MaterialName,
                        @RequiredQuantity,
                        @Unit
                    );
                `);
        }

        // Insert First Floor BOQ items.
        for (const item of normalizedFirstFloor) {
            await request()
                .input('FloorID', sql.Int, firstFloorId)
                .input('MaterialName', sql.NVarChar(100), item.material)
                .input(
                    'RequiredQuantity',
                    sql.Decimal(14, 3),
                    item.quantity
                )
                .input('Unit', sql.NVarChar(60), item.unit)
                .query(`
                    INSERT INTO dbo.DesignBOQItems
                    (
                        FloorID,
                        MaterialName,
                        RequiredQuantity,
                        Unit
                    )
                    VALUES
                    (
                        @FloorID,
                        @MaterialName,
                        @RequiredQuantity,
                        @Unit
                    );
                `);
        }

        await transaction.commit();

        return res.status(200).json({
            success: true,
            message: 'Design BOQ saved successfully.',
            designId,
            groundFloorCount: normalizedGroundFloor.length,
            firstFloorCount: normalizedFirstFloor.length,
        });

    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error('BOQ rollback error:', rollbackError);
            }
        }

        console.error('Save Design BOQ Both Floors Error:', error);

        const validationMessages = [
            'Design not found or unavailable for editing.',
            'Both design floors must exist.'
        ];

        if (
            (error.number >= 50000 && error.number <= 59999) ||
            validationMessages.includes(error.message)
        ) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to save design BOQ.',
        });
    }
};



const addDesignPillar = async (req, res) => {
    try {
        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        const {
            roomId,
            wallId,
            pillarType,
            cornerCode,
            widthInches,
            depthInches,
            positionFromWallStart,
            createFourCornerPillars
        } = req.body;

        // ==========================================
        // ROOM-LEVEL FOUR-CORNER PILLAR CONFIGURATION
        // ==========================================
        if (typeof createFourCornerPillars === 'boolean') {
            const parsedRoomId = Number(roomId);
            const width = Number(widthInches);
            const depth = Number(depthInches);

            if (!Number.isInteger(parsedRoomId) || parsedRoomId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'A valid roomId is required.'
                });
            }

            // Verify room ownership and get room dimensions.
            const roomResult = await pool.request()
                .input('RoomID', sql.Int, parsedRoomId)
                .input('ArchitectID', sql.Int, architectId)
                .query(`
                    SELECT
                        DR.RoomID,
                        DR.Length,
                        DR.Width,
                        DF.FloorID
                    FROM DesignRooms DR
                    INNER JOIN DesignFloors DF
                        ON DR.FloorID = DF.FloorID
                    INNER JOIN HouseDesigns HD
                        ON DF.DesignID = HD.DesignID
                    WHERE DR.RoomID = @RoomID
                      AND HD.ArchitectID = @ArchitectID
                      AND HD.IsPublished = 0
                `);

            if (roomResult.recordset.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Room not found, not owned by this architect, or design is published.'
                });
            }

            // Checkbox unchecked: remove only this room's corner pillars.
            // Wall-mounted pillars are not affected.
            if (!createFourCornerPillars) {
                await pool.request()
                    .input('RoomID', sql.Int, parsedRoomId)
                    .query(`
                        DELETE FROM DesignPillars
                        WHERE RoomID = @RoomID
                          AND PillarType = 'Corner'
                          AND CornerCode IN ('C1', 'C2', 'C3', 'C4')
                    `);

                return res.status(200).json({
                    success: true,
                    message: 'Four-corner pillars removed successfully.'
                });
            }

            // Checkbox checked: validate selected dimensions.
            if (
                !Number.isFinite(width) ||
                !Number.isFinite(depth) ||
                width <= 0 ||
                depth <= 0 ||
                width > 999.99 ||
                depth > 999.99
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Pillar width and depth must be greater than 0 and cannot exceed 999.99 inches.'
                });
            }

            const room = roomResult.recordset[0];

            // Pillars must physically fit within the room dimensions.
            if (
                width / 12 > Number(room.Length) ||
                depth / 12 > Number(room.Width)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Pillar dimensions cannot be larger than the room dimensions.'
                });
            }

            const corners = ['C1', 'C2', 'C3', 'C4'];
            const savedPillars = [];

            // Fetch existing corner pillars for this room.
            const existingResult = await pool.request()
                .input('RoomID', sql.Int, parsedRoomId)
                .query(`
                    SELECT
                        PillarID,
                        CornerCode
                    FROM DesignPillars
                    WHERE RoomID = @RoomID
                      AND PillarType = 'Corner'
                      AND CornerCode IN ('C1', 'C2', 'C3', 'C4')
                    ORDER BY PillarID
                `);

            // Keep one record per corner.
            // Remove duplicates if previous saves created any.
            const existingByCorner = new Map();

            for (const pillar of existingResult.recordset) {
                if (!existingByCorner.has(pillar.CornerCode)) {
                    existingByCorner.set(pillar.CornerCode, pillar);
                } else {
                    await pool.request()
                        .input('PillarID', sql.Int, pillar.PillarID)
                        .query(`
                            DELETE FROM DesignPillars
                            WHERE PillarID = @PillarID
                        `);
                }
            }

            // Create missing pillars or update existing ones.
            for (const corner of corners) {
                const existingPillar = existingByCorner.get(corner);

                if (existingPillar) {
                    const updateResult = await pool.request()
                        .input('PillarID', sql.Int, existingPillar.PillarID)
                        .input('WidthInches', sql.Decimal(5, 2), width)
                        .input('DepthInches', sql.Decimal(5, 2), depth)
                        .query(`
                            UPDATE DesignPillars
                            SET
                                WidthInches = @WidthInches,
                                DepthInches = @DepthInches
                            OUTPUT INSERTED.*
                            WHERE PillarID = @PillarID
                        `);

                    savedPillars.push(updateResult.recordset[0]);
                } else {
                    const insertResult = await pool.request()
                        .input('RoomID', sql.Int, parsedRoomId)
                        .input('PillarType', sql.NVarChar(40), 'Corner')
                        .input('CornerCode', sql.NVarChar(20), corner)
                        .input('WidthInches', sql.Decimal(5, 2), width)
                        .input('DepthInches', sql.Decimal(5, 2), depth)
                        .query(`
                            INSERT INTO DesignPillars (
                                RoomID,
                                WallID,
                                PillarType,
                                CornerCode,
                                WidthInches,
                                DepthInches,
                                PositionFromWallStart
                            )
                            OUTPUT INSERTED.*
                            VALUES (
                                @RoomID,
                                NULL,
                                @PillarType,
                                @CornerCode,
                                @WidthInches,
                                @DepthInches,
                                NULL
                            )
                        `);

                    savedPillars.push(insertResult.recordset[0]);
                }
            }

            return res.status(200).json({
                success: true,
                message: 'Four corner pillars saved successfully.',
                pillars: savedPillars
            });
        }

        // ==========================================
        // EXISTING SINGLE PILLAR CONFIGURATION
        // ==========================================

        const parsedRoomId = roomId ? Number(roomId) : null;
        const parsedWallId = wallId ? Number(wallId) : null;

        const width = Number(widthInches);
        const depth = Number(depthInches);

        const position =
            positionFromWallStart === undefined ||
            positionFromWallStart === null ||
            positionFromWallStart === ''
                ? null
                : Number(positionFromWallStart);

        if (
            (parsedRoomId === null) === (parsedWallId === null)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Provide either roomId or wallId, not both.'
            });
        }

        if (
            !pillarType ||
            typeof pillarType !== 'string' ||
            pillarType.trim().length > 40
        ) {
            return res.status(400).json({
                success: false,
                message: 'A valid pillarType is required.'
            });
        }

        if (
            !Number.isFinite(width) ||
            !Number.isFinite(depth) ||
            width <= 0 ||
            depth <= 0 ||
            width > 999.99 ||
            depth > 999.99
        ) {
            return res.status(400).json({
                success: false,
                message: 'Pillar width and depth must be positive and cannot exceed 999.99 inches.'
            });
        }

        if (
            position !== null &&
            (!Number.isFinite(position) || position < 0)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Pillar position must be a valid non-negative number.'
            });
        }

        let ownershipQuery;

        if (parsedRoomId !== null) {
            ownershipQuery = await pool.request()
                .input('RoomID', sql.Int, parsedRoomId)
                .input('ArchitectID', sql.Int, architectId)
                .query(`
                    SELECT DR.RoomID
                    FROM DesignRooms DR
                    INNER JOIN DesignFloors DF
                        ON DR.FloorID = DF.FloorID
                    INNER JOIN HouseDesigns HD
                        ON DF.DesignID = HD.DesignID
                    WHERE DR.RoomID = @RoomID
                      AND HD.ArchitectID = @ArchitectID
                      AND HD.IsPublished = 0
                `);
        } else {
            ownershipQuery = await pool.request()
                .input('WallID', sql.Int, parsedWallId)
                .input('ArchitectID', sql.Int, architectId)
                .query(`
                    SELECT DW.WallID
                    FROM DesignWalls DW
                    INNER JOIN DesignFloors DF
                        ON DW.FloorID = DF.FloorID
                    INNER JOIN HouseDesigns HD
                        ON DF.DesignID = HD.DesignID
                    WHERE DW.WallID = @WallID
                      AND HD.ArchitectID = @ArchitectID
                      AND HD.IsPublished = 0
                `);
        }

        if (ownershipQuery.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Room or wall not found, not owned by this architect, or design is published.'
            });
        }

        // No position-based wall-length validation here.
        // Combined wall capacity is validated by the frontend.

        const insertResult = await pool.request()
            .input('RoomID', sql.Int, parsedRoomId)
            .input('WallID', sql.Int, parsedWallId)
            .input('PillarType', sql.NVarChar(40), pillarType.trim())
            .input('CornerCode', sql.NVarChar(20), cornerCode || null)
            .input('WidthInches', sql.Decimal(5, 2), width)
            .input('DepthInches', sql.Decimal(5, 2), depth)
            .input('PositionFromWallStart', sql.Decimal(8, 2), position)
            .query(`
                INSERT INTO DesignPillars (
                    RoomID,
                    WallID,
                    PillarType,
                    CornerCode,
                    WidthInches,
                    DepthInches,
                    PositionFromWallStart
                )
                OUTPUT INSERTED.*
                VALUES (
                    @RoomID,
                    @WallID,
                    @PillarType,
                    @CornerCode,
                    @WidthInches,
                    @DepthInches,
                    @PositionFromWallStart
                )
            `);

        return res.status(201).json({
            success: true,
            message: 'Pillar added successfully.',
            pillar: insertResult.recordset[0]
        });

    } catch (error) {
        console.error('Add design pillar error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to add pillar.'
        });
    }
};


const updateDesignPillar = async (req, res) => {
    try {
        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const { pillarId } = req.params;

        const {
            roomId,
            wallId,
            pillarType,
            cornerCode,
            widthInches,
            depthInches,
            positionFromWallStart
        } = req.body;

        const hasRoomId =
            roomId !== undefined &&
            roomId !== null &&
            roomId !== '';

        const hasWallId =
            wallId !== undefined &&
            wallId !== null &&
            wallId !== '';

        if (hasRoomId === hasWallId) {
            return res.status(400).json({
                message: 'A pillar must belong to either a room or a wall, not both.'
            });
        }

        if (
            !pillarType ||
            typeof pillarType !== 'string' ||
            pillarType.trim().length > 20
        ) {
            return res.status(400).json({
                message: 'Valid pillar type is required (maximum 20 characters).'
            });
        }

        const width = Number(widthInches);
        const depth = Number(depthInches);

        if (
            !Number.isFinite(width) ||
            !Number.isFinite(depth) ||
            width <= 0 ||
            depth <= 0 ||
            width > 999.99 ||
            depth > 999.99
        ) {
            return res.status(400).json({
                message: 'Pillar width and depth must be positive values up to 999.99 inches.'
            });
        }

        let position = null;

        if (
            positionFromWallStart !== undefined &&
            positionFromWallStart !== null &&
            positionFromWallStart !== ''
        ) {
            position = Number(positionFromWallStart);

            if (!Number.isFinite(position) || position < 0) {
                return res.status(400).json({
                    message: 'Pillar position must be a non-negative number.'
                });
            }
        }

        if (
            cornerCode !== undefined &&
            cornerCode !== null &&
            String(cornerCode).length > 10
        ) {
            return res.status(400).json({
                message: 'Corner code cannot exceed 10 characters.'
            });
        }

        const pool = await poolPromise;

        // Find the existing pillar and its current design and floor.
        const existing = await pool.request()
            .input('PillarID', sql.Int, pillarId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    DP.PillarID,
                    DF.DesignID AS ExistingDesignID,
                    DF.FloorID AS ExistingFloorID
                FROM DesignPillars DP
                LEFT JOIN DesignRooms DR
                    ON DP.RoomID = DR.RoomID
                LEFT JOIN DesignWalls DW
                    ON DP.WallID = DW.WallID
                INNER JOIN DesignFloors DF
                    ON DF.FloorID = COALESCE(DR.FloorID, DW.FloorID)
                INNER JOIN HouseDesigns HD
                    ON HD.DesignID = DF.DesignID
                WHERE DP.PillarID = @PillarID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (existing.recordset.length === 0) {
            return res.status(404).json({
                message: 'Pillar not found or you are not authorized to update it.'
            });
        }

        const existingDesignId =
            existing.recordset[0].ExistingDesignID;

        const existingFloorId =
            existing.recordset[0].ExistingFloorID;

        // If the pillar is assigned to a room, verify that room
        // belongs to the same design and floor as the existing pillar.
        if (hasRoomId) {
            const room = await pool.request()
                .input('RoomID', sql.Int, Number(roomId))
                .input('ArchitectID', sql.Int, architectId)
                .query(`
                    SELECT
                        DR.RoomID,
                        DF.DesignID,
                        DF.FloorID
                    FROM DesignRooms DR
                    INNER JOIN DesignFloors DF
                        ON DR.FloorID = DF.FloorID
                    INNER JOIN HouseDesigns HD
                        ON HD.DesignID = DF.DesignID
                    WHERE DR.RoomID = @RoomID
                      AND HD.ArchitectID = @ArchitectID
                      AND HD.IsPublished = 0
                `);

            if (room.recordset.length === 0) {
                return res.status(404).json({
                    message: 'Target room not found or you are not authorized to use it.'
                });
            }

            if (
                Number(room.recordset[0].DesignID) !== Number(existingDesignId) ||
                Number(room.recordset[0].FloorID) !== Number(existingFloorId)
            ) {
                return res.status(400).json({
                    message: 'The target room must belong to the same floor and design as the pillar.'
                });
            }
        }

        // If the pillar is assigned to a wall, verify that wall
        // belongs to the same design and floor as the existing pillar.
        if (hasWallId) {
            const wall = await pool.request()
                .input('WallID', sql.Int, Number(wallId))
                .input('ArchitectID', sql.Int, architectId)
                .query(`
                    SELECT
                        DW.WallID,
                        DF.DesignID,
                        DF.FloorID
                    FROM DesignWalls DW
                    INNER JOIN DesignFloors DF
                        ON DW.FloorID = DF.FloorID
                    INNER JOIN HouseDesigns HD
                        ON HD.DesignID = DF.DesignID
                    WHERE DW.WallID = @WallID
                      AND HD.ArchitectID = @ArchitectID
                      AND HD.IsPublished = 0
                `);

            if (wall.recordset.length === 0) {
                return res.status(404).json({
                    message: 'Target wall not found or you are not authorized to use it.'
                });
            }

            if (
                Number(wall.recordset[0].DesignID) !== Number(existingDesignId) ||
                Number(wall.recordset[0].FloorID) !== Number(existingFloorId)
            ) {
                return res.status(400).json({
                    message: 'The target wall must belong to the same floor and design as the pillar.'
                });
            }

            // Wall capacity is validated by the frontend.
            // No position-based overlap validation is performed here.
        }

        const result = await pool.request()
            .input('PillarID', sql.Int, pillarId)
            .input('RoomID', sql.Int, hasRoomId ? Number(roomId) : null)
            .input('WallID', sql.Int, hasWallId ? Number(wallId) : null)
            .input('PillarType', sql.NVarChar(20), pillarType.trim())
            .input(
                'CornerCode',
                sql.NVarChar(10),
                cornerCode ? String(cornerCode).trim() : null
            )
            .input('WidthInches', sql.Decimal(5, 2), width)
            .input('DepthInches', sql.Decimal(5, 2), depth)
            .input('PositionFromWallStart', sql.Decimal(8, 2), position)
            .query(`
                UPDATE DesignPillars
                SET
                    RoomID = @RoomID,
                    WallID = @WallID,
                    PillarType = @PillarType,
                    CornerCode = @CornerCode,
                    WidthInches = @WidthInches,
                    DepthInches = @DepthInches,
                    PositionFromWallStart = @PositionFromWallStart
                WHERE PillarID = @PillarID;

                SELECT @@ROWCOUNT AS AffectedRows;
            `);

        if (result.recordset[0].AffectedRows === 0) {
            return res.status(404).json({
                message: 'Pillar was not updated.'
            });
        }

        return res.status(200).json({
            message: 'Pillar updated successfully.'
        });

    } catch (error) {
        console.error('Update Design Pillar Error:', error);

        return res.status(500).json({
            message: 'Failed to update pillar.',
            error: error.message
        });
    }
};

const deleteDesignPillar = async (req, res) => {
    try {
        const pillarId = Number(req.params.pillarId);

        if (!Number.isInteger(pillarId) || pillarId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid pillar ID.'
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

        const result = await pool.request()
            .input('PillarID', sql.Int, pillarId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                DELETE DP
                FROM DesignPillars DP
                LEFT JOIN DesignRooms DR ON DP.RoomID = DR.RoomID
                LEFT JOIN DesignWalls DW ON DP.WallID = DW.WallID
                INNER JOIN DesignFloors DF
                    ON DF.FloorID = COALESCE(DR.FloorID, DW.FloorID)
                INNER JOIN HouseDesigns HD
                    ON DF.DesignID = HD.DesignID
                WHERE DP.PillarID = @PillarID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0;

                SELECT @@ROWCOUNT AS DeletedCount;
            `);

        if (result.recordset[0].DeletedCount === 0) {
            return res.status(404).json({
                success: false,
                message: 'Pillar not found or access denied.'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Pillar deleted successfully.'
        });

    } catch (error) {
        console.error('Delete design pillar error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to delete pillar.'
        });
    }
};


const addDesignBeam = async (req, res) => {
    try {
        const wallId = Number(req.body.wallId);
        const width = Number(req.body.widthInches);
        const depth = Number(req.body.depthInches);
        const start = Number(req.body.startPosition);
        const end = Number(req.body.endPosition);

        if (!Number.isInteger(wallId) || wallId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Valid wall ID is required.'
            });
        }

        if (
            !Number.isFinite(width) || width <= 0 || width > 999.99 ||
            !Number.isFinite(depth) || depth <= 0 || depth > 999.99 ||
            !Number.isFinite(start) || start < 0 ||
            !Number.isFinite(end) || end <= start
        ) {
            return res.status(400).json({
                success: false,
                message: 'Beam dimensions and positions are invalid.'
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

        const wallResult = await pool.request()
            .input('WallID', sql.Int, wallId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DW.Length
                FROM DesignWalls DW
                INNER JOIN DesignFloors DF ON DW.FloorID = DF.FloorID
                INNER JOIN HouseDesigns HD ON DF.DesignID = HD.DesignID
                WHERE DW.WallID = @WallID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (wallResult.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Wall not found or access denied.'
            });
        }

        if (end > Number(wallResult.recordset[0].Length)) {
            return res.status(400).json({
                success: false,
                message: 'Beam end position exceeds the wall length.'
            });
        }

        const result = await pool.request()
            .input('WallID', sql.Int, wallId)
            .input('WidthInches', sql.Decimal(5, 2), width)
            .input('DepthInches', sql.Decimal(5, 2), depth)
            .input('StartPosition', sql.Decimal(8, 2), start)
            .input('EndPosition', sql.Decimal(8, 2), end)
            .query(`
                INSERT INTO DesignBeams (
                    WallID,
                    WidthInches,
                    DepthInches,
                    StartPosition,
                    EndPosition
                )
                OUTPUT INSERTED.*
                VALUES (
                    @WallID,
                    @WidthInches,
                    @DepthInches,
                    @StartPosition,
                    @EndPosition
                );
            `);

        return res.status(201).json({
            success: true,
            message: 'Beam added successfully.',
            beam: result.recordset[0]
        });

    } catch (error) {
        console.error('Add design beam error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to add beam.'
        });
    }
};


const updateDesignBeam = async (req, res) => {
    try {
        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                message: 'Architect profile not found.'
            });
        }

        const { beamId } = req.params;

        const {
            wallId,
            widthInches,
            depthInches,
            startPosition,
            endPosition
        } = req.body;

        const width = Number(widthInches);
        const depth = Number(depthInches);
        const start = Number(startPosition);
        const end = Number(endPosition);

        if (
            !wallId ||
            !Number.isFinite(width) ||
            !Number.isFinite(depth) ||
            !Number.isFinite(start) ||
            !Number.isFinite(end) ||
            width <= 0 ||
            depth <= 0 ||
            width > 999.99 ||
            depth > 999.99 ||
            start < 0 ||
            end <= start
        ) {
            return res.status(400).json({
                message: 'Valid wall, dimensions, and beam start/end positions are required.'
            });
        }

        const pool = await poolPromise;

        // Find the existing beam and its current design and floor.
        const existing = await pool.request()
            .input('BeamID', sql.Int, beamId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    DB.BeamID,
                    DF.DesignID AS ExistingDesignID,
                    DF.FloorID AS ExistingFloorID
                FROM DesignBeams DB
                INNER JOIN DesignWalls DW
                    ON DB.WallID = DW.WallID
                INNER JOIN DesignFloors DF
                    ON DW.FloorID = DF.FloorID
                INNER JOIN HouseDesigns HD
                    ON HD.DesignID = DF.DesignID
                WHERE DB.BeamID = @BeamID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (existing.recordset.length === 0) {
            return res.status(404).json({
                message: 'Beam not found or you are not authorized to update it.'
            });
        }

        const existingDesignId =
            existing.recordset[0].ExistingDesignID;

        const existingFloorId =
            existing.recordset[0].ExistingFloorID;

        // Verify that the target wall belongs to the same design and floor.
        const wall = await pool.request()
            .input('WallID', sql.Int, wallId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT
                    DW.WallID,
                    DW.Length,
                    DF.DesignID,
                    DF.FloorID
                FROM DesignWalls DW
                INNER JOIN DesignFloors DF
                    ON DW.FloorID = DF.FloorID
                INNER JOIN HouseDesigns HD
                    ON HD.DesignID = DF.DesignID
                WHERE DW.WallID = @WallID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (wall.recordset.length === 0) {
            return res.status(404).json({
                message: 'Target wall not found or you are not authorized to use it.'
            });
        }

        if (
            Number(wall.recordset[0].DesignID) !== Number(existingDesignId) ||
            Number(wall.recordset[0].FloorID) !== Number(existingFloorId)
        ) {
            return res.status(400).json({
                message: 'The target wall must belong to the same floor and design as the beam.'
            });
        }

        if (end > Number(wall.recordset[0].Length)) {
            return res.status(400).json({
                message: 'Beam end position cannot exceed the target wall length.'
            });
        }

        const result = await pool.request()
            .input('BeamID', sql.Int, beamId)
            .input('WallID', sql.Int, wallId)
            .input('WidthInches', sql.Decimal(5, 2), width)
            .input('DepthInches', sql.Decimal(5, 2), depth)
            .input('StartPosition', sql.Decimal(8, 2), start)
            .input('EndPosition', sql.Decimal(8, 2), end)
            .query(`
                UPDATE DesignBeams
                SET
                    WallID = @WallID,
                    WidthInches = @WidthInches,
                    DepthInches = @DepthInches,
                    StartPosition = @StartPosition,
                    EndPosition = @EndPosition
                WHERE BeamID = @BeamID;

                SELECT @@ROWCOUNT AS AffectedRows;
            `);

        if (result.recordset[0].AffectedRows === 0) {
            return res.status(404).json({
                message: 'Beam was not updated.'
            });
        }

        return res.status(200).json({
            message: 'Beam updated successfully.'
        });

    } catch (error) {
        console.error('Update Design Beam Error:', error);

        return res.status(500).json({
            message: 'Failed to update beam.',
            error: error.message
        });
    }
};

const deleteDesignBeam = async (req, res) => {
    try {
        const beamId = Number(req.params.beamId);

        if (!Number.isInteger(beamId) || beamId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid beam ID.'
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

        const result = await pool.request()
            .input('BeamID', sql.Int, beamId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                DELETE DB
                FROM DesignBeams DB
                INNER JOIN DesignWalls DW ON DB.WallID = DW.WallID
                INNER JOIN DesignFloors DF ON DW.FloorID = DF.FloorID
                INNER JOIN HouseDesigns HD ON DF.DesignID = HD.DesignID
                WHERE DB.BeamID = @BeamID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0;

                SELECT @@ROWCOUNT AS DeletedCount;
            `);

        if (result.recordset[0].DeletedCount === 0) {
            return res.status(404).json({
                success: false,
                message: 'Beam not found or access denied.'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Beam deleted successfully.'
        });

    } catch (error) {
        console.error('Delete design beam error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to delete beam.'
        });
    }
};


const addDesignStaircase = async (req, res) => {
    try {
        const floorId = Number(req.params.floorId);
        const { stairType, length, width } = req.body;

        const allowedTypes = ['Straight', 'L-Shaped', 'U-Shaped'];

        const stairLength = Number(length);
        const stairWidth = Number(width);

        if (!Number.isInteger(floorId) || floorId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid floor ID.'
            });
        }

        if (!allowedTypes.includes(stairType)) {
            return res.status(400).json({
                success: false,
                message: 'Stair type must be Straight, L-Shaped or U-Shaped.'
            });
        }

        if (
            !Number.isFinite(stairLength) || stairLength <= 0 ||
            !Number.isFinite(stairWidth) || stairWidth <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Staircase length and width must be positive numbers.'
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

        const floorResult = await pool.request()
            .input('FloorID', sql.Int, floorId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DF.FloorID
                FROM DesignFloors DF
                INNER JOIN HouseDesigns HD
                    ON DF.DesignID = HD.DesignID
                WHERE DF.FloorID = @FloorID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (floorResult.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Floor not found or access denied.'
            });
        }

        const result = await pool.request()
            .input('FloorID', sql.Int, floorId)
            .input('StairType', sql.NVarChar(20), stairType)
            .input('Length', sql.Decimal(8, 2), stairLength)
            .input('Width', sql.Decimal(8, 2), stairWidth)
            .query(`
                INSERT INTO DesignStaircases (
                    FloorID,
                    StairType,
                    Length,
                    Width
                )
                OUTPUT INSERTED.*
                VALUES (
                    @FloorID,
                    @StairType,
                    @Length,
                    @Width
                );
            `);

        return res.status(201).json({
            success: true,
            message: 'Staircase added successfully.',
            staircase: result.recordset[0]
        });

    } catch (error) {
        console.error('Add design staircase error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to add staircase.'
        });
    }
};


const updateDesignStaircase = async (req, res) => {
    try {
        const staircaseId = Number(req.params.staircaseId);
        const { stairType, length, width } = req.body;

        const allowedTypes = ['Straight', 'L-Shaped', 'U-Shaped'];

        const stairLength = Number(length);
        const stairWidth = Number(width);

        if (!Number.isInteger(staircaseId) || staircaseId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid staircase ID.'
            });
        }

        if (
            !allowedTypes.includes(stairType) ||
            !Number.isFinite(stairLength) || stairLength <= 0 ||
            !Number.isFinite(stairWidth) || stairWidth <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Staircase type, length or width is invalid.'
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

        const ownershipResult = await pool.request()
            .input('StaircaseID', sql.Int, staircaseId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DS.StaircaseID
                FROM DesignStaircases DS
                INNER JOIN DesignFloors DF ON DS.FloorID = DF.FloorID
                INNER JOIN HouseDesigns HD ON DF.DesignID = HD.DesignID
                WHERE DS.StaircaseID = @StaircaseID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (ownershipResult.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Staircase not found or access denied.'
            });
        }

        await pool.request()
            .input('StaircaseID', sql.Int, staircaseId)
            .input('StairType', sql.NVarChar(20), stairType)
            .input('Length', sql.Decimal(8, 2), stairLength)
            .input('Width', sql.Decimal(8, 2), stairWidth)
            .query(`
                UPDATE DesignStaircases
                SET
                    StairType = @StairType,
                    Length = @Length,
                    Width = @Width
                WHERE StaircaseID = @StaircaseID
            `);

        return res.status(200).json({
            success: true,
            message: 'Staircase updated successfully.'
        });

    } catch (error) {
        console.error('Update design staircase error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to update staircase.'
        });
    }
};


const deleteDesignStaircase = async (req, res) => {
    try {
        const staircaseId = Number(req.params.staircaseId);

        if (!Number.isInteger(staircaseId) || staircaseId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid staircase ID.'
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

        const ownershipResult = await pool.request()
            .input('StaircaseID', sql.Int, staircaseId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DS.StaircaseID
                FROM DesignStaircases DS
                INNER JOIN DesignFloors DF ON DS.FloorID = DF.FloorID
                INNER JOIN HouseDesigns HD ON DF.DesignID = HD.DesignID
                WHERE DS.StaircaseID = @StaircaseID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (ownershipResult.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Staircase not found or access denied.'
            });
        }

        await pool.request()
            .input('StaircaseID', sql.Int, staircaseId)
            .query(`
                DELETE FROM DesignStairFlights
                WHERE StaircaseID = @StaircaseID;

                DELETE FROM DesignStaircases
                WHERE StaircaseID = @StaircaseID;
            `);

        return res.status(200).json({
            success: true,
            message: 'Staircase and its flights deleted successfully.'
        });

    } catch (error) {
        console.error('Delete design staircase error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to delete staircase.'
        });
    }
};


const addDesignStairFlight = async (req, res) => {
    try {
        const staircaseId = Number(req.params.staircaseId);

        const {
            flightNumber,
            steps,
            flightWidth,
            landingLength,
            landingWidth
        } = req.body;

        const parsedFlightNumber = Number(flightNumber);
        const parsedSteps = Number(steps);
        const parsedFlightWidth = Number(flightWidth);

        const parsedLandingLength =
            landingLength === undefined || landingLength === null || landingLength === ''
                ? null
                : Number(landingLength);

        const parsedLandingWidth =
            landingWidth === undefined || landingWidth === null || landingWidth === ''
                ? null
                : Number(landingWidth);

        if (!Number.isInteger(staircaseId) || staircaseId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid staircase ID.'
            });
        }

        if (
            !Number.isInteger(parsedFlightNumber) || parsedFlightNumber <= 0 ||
            !Number.isInteger(parsedSteps) || parsedSteps <= 0 ||
            !Number.isFinite(parsedFlightWidth) || parsedFlightWidth <= 0 ||
            (
                parsedLandingLength !== null &&
                (!Number.isFinite(parsedLandingLength) || parsedLandingLength <= 0)
            ) ||
            (
                parsedLandingWidth !== null &&
                (!Number.isFinite(parsedLandingWidth) || parsedLandingWidth <= 0)
            )
        ) {
            return res.status(400).json({
                success: false,
                message: 'Flight number, steps, width or landing dimensions are invalid.'
            });
        }

        if (
            (parsedLandingLength === null) !==
            (parsedLandingWidth === null)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Provide both landing length and landing width, or leave both empty.'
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

        const staircaseResult = await pool.request()
            .input('StaircaseID', sql.Int, staircaseId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DS.StaircaseID
                FROM DesignStaircases DS
                INNER JOIN DesignFloors DF ON DS.FloorID = DF.FloorID
                INNER JOIN HouseDesigns HD ON DF.DesignID = HD.DesignID
                WHERE DS.StaircaseID = @StaircaseID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (staircaseResult.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Staircase not found or access denied.'
            });
        }

        const duplicateResult = await pool.request()
            .input('StaircaseID', sql.Int, staircaseId)
            .input('FlightNumber', sql.Int, parsedFlightNumber)
            .query(`
                SELECT FlightID
                FROM DesignStairFlights
                WHERE StaircaseID = @StaircaseID
                  AND FlightNumber = @FlightNumber
            `);

        if (duplicateResult.recordset.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'This flight number already exists for the staircase.'
            });
        }

        const result = await pool.request()
            .input('StaircaseID', sql.Int, staircaseId)
            .input('FlightNumber', sql.Int, parsedFlightNumber)
            .input('Steps', sql.Int, parsedSteps)
            .input('FlightWidth', sql.Decimal(8, 2), parsedFlightWidth)
            .input('LandingLength', sql.Decimal(8, 2), parsedLandingLength)
            .input('LandingWidth', sql.Decimal(8, 2), parsedLandingWidth)
            .query(`
                INSERT INTO DesignStairFlights (
                    StaircaseID,
                    FlightNumber,
                    Steps,
                    FlightWidth,
                    LandingLength,
                    LandingWidth
                )
                OUTPUT INSERTED.*
                VALUES (
                    @StaircaseID,
                    @FlightNumber,
                    @Steps,
                    @FlightWidth,
                    @LandingLength,
                    @LandingWidth
                );
            `);

        return res.status(201).json({
            success: true,
            message: 'Staircase flight added successfully.',
            flight: result.recordset[0]
        });

    } catch (error) {
        console.error('Add staircase flight error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to add staircase flight.'
        });
    }
};


const updateDesignStairFlight = async (req, res) => {
    try {
        const flightId = Number(req.params.flightId);

        const {
            flightNumber,
            steps,
            flightWidth,
            landingLength,
            landingWidth
        } = req.body;

        const parsedFlightNumber = Number(flightNumber);
        const parsedSteps = Number(steps);
        const parsedFlightWidth = Number(flightWidth);

        const parsedLandingLength =
            landingLength === undefined || landingLength === null || landingLength === ''
                ? null
                : Number(landingLength);

        const parsedLandingWidth =
            landingWidth === undefined || landingWidth === null || landingWidth === ''
                ? null
                : Number(landingWidth);

        if (!Number.isInteger(flightId) || flightId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid flight ID.'
            });
        }

        if (
            !Number.isInteger(parsedFlightNumber) || parsedFlightNumber <= 0 ||
            !Number.isInteger(parsedSteps) || parsedSteps <= 0 ||
            !Number.isFinite(parsedFlightWidth) || parsedFlightWidth <= 0 ||
            (
                parsedLandingLength !== null &&
                (!Number.isFinite(parsedLandingLength) || parsedLandingLength <= 0)
            ) ||
            (
                parsedLandingWidth !== null &&
                (!Number.isFinite(parsedLandingWidth) || parsedLandingWidth <= 0)
            ) ||
            (
                (parsedLandingLength === null) !==
                (parsedLandingWidth === null)
            )
        ) {
            return res.status(400).json({
                success: false,
                message: 'Flight number, steps, width or landing dimensions are invalid.'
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

        const ownershipResult = await pool.request()
            .input('FlightID', sql.Int, flightId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                SELECT DSF.StaircaseID
                FROM DesignStairFlights DSF
                INNER JOIN DesignStaircases DS ON DSF.StaircaseID = DS.StaircaseID
                INNER JOIN DesignFloors DF ON DS.FloorID = DF.FloorID
                INNER JOIN HouseDesigns HD ON DF.DesignID = HD.DesignID
                WHERE DSF.FlightID = @FlightID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0
            `);

        if (ownershipResult.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Flight not found or access denied.'
            });
        }

        const staircaseId = ownershipResult.recordset[0].StaircaseID;

        const duplicateResult = await pool.request()
            .input('StaircaseID', sql.Int, staircaseId)
            .input('FlightID', sql.Int, flightId)
            .input('FlightNumber', sql.Int, parsedFlightNumber)
            .query(`
                SELECT FlightID
                FROM DesignStairFlights
                WHERE StaircaseID = @StaircaseID
                  AND FlightNumber = @FlightNumber
                  AND FlightID <> @FlightID
            `);

        if (duplicateResult.recordset.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'This flight number already exists for the staircase.'
            });
        }

        await pool.request()
            .input('FlightID', sql.Int, flightId)
            .input('FlightNumber', sql.Int, parsedFlightNumber)
            .input('Steps', sql.Int, parsedSteps)
            .input('FlightWidth', sql.Decimal(8, 2), parsedFlightWidth)
            .input('LandingLength', sql.Decimal(8, 2), parsedLandingLength)
            .input('LandingWidth', sql.Decimal(8, 2), parsedLandingWidth)
            .query(`
                UPDATE DesignStairFlights
                SET
                    FlightNumber = @FlightNumber,
                    Steps = @Steps,
                    FlightWidth = @FlightWidth,
                    LandingLength = @LandingLength,
                    LandingWidth = @LandingWidth
                WHERE FlightID = @FlightID
            `);

        return res.status(200).json({
            success: true,
            message: 'Staircase flight updated successfully.'
        });

    } catch (error) {
        console.error('Update staircase flight error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to update staircase flight.'
        });
    }
};


const deleteDesignStairFlight = async (req, res) => {
    try {
        const flightId = Number(req.params.flightId);

        if (!Number.isInteger(flightId) || flightId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid flight ID.'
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

        const result = await pool.request()
            .input('FlightID', sql.Int, flightId)
            .input('ArchitectID', sql.Int, architectId)
            .query(`
                DELETE DSF
                FROM DesignStairFlights DSF
                INNER JOIN DesignStaircases DS
                    ON DSF.StaircaseID = DS.StaircaseID
                INNER JOIN DesignFloors DF
                    ON DS.FloorID = DF.FloorID
                INNER JOIN HouseDesigns HD
                    ON DF.DesignID = HD.DesignID
                WHERE DSF.FlightID = @FlightID
                  AND HD.ArchitectID = @ArchitectID
                  AND HD.IsPublished = 0;

                SELECT @@ROWCOUNT AS DeletedCount;
            `);

        if (result.recordset[0].DeletedCount === 0) {
            return res.status(404).json({
                success: false,
                message: 'Flight not found or access denied.'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Staircase flight deleted successfully.'
        });

    } catch (error) {
        console.error('Delete staircase flight error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to delete staircase flight.'
        });
    }
};


const saveSharedWallConnection = async (req, res) => {
    try {
        const {
            room1Id,
            wall1Id,
            room2Id,
            wall2Id,
            room1SharedLength,
            room1IsOpen = false,
            room2SharedLength,
            room2IsOpen = false
        } = req.body;

        // ------------------------------------------
        // 1. Validate IDs
        // ------------------------------------------

        const ids = [
            Number(room1Id),
            Number(wall1Id),
            Number(room2Id),
            Number(wall2Id)
        ];

        if (
            ids.some(id => !Number.isInteger(id) || id <= 0) ||
            ids[0] === ids[2]
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'Two different valid rooms and their wall IDs are required.'
            });
        }

        // Each room must have its own physical wall record.
        if (ids[1] === ids[3]) {
            return res.status(400).json({
                success: false,
                message:
                    'Each room must reference its own physical wall record.'
            });
        }

        // ------------------------------------------
        // 2. Validate open states
        // ------------------------------------------

        if (
            typeof room1IsOpen !== 'boolean' ||
            typeof room2IsOpen !== 'boolean'
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'Both Open Wall values must be true or false.'
            });
        }

        // ------------------------------------------
        // 3. Parse shared lengths
        // ------------------------------------------

        const parseLength = (value, fieldName) => {
            if (
                value === null ||
                value === undefined ||
                value === ''
            ) {
                return null;
            }

            const parsed = Number(value);

            if (!Number.isFinite(parsed) || parsed <= 0) {
                throw new Error(
                    `${fieldName} must be a positive number.`
                );
            }

            if (parsed > 999999.99) {
                throw new Error(
                    `${fieldName} is too large.`
                );
            }

            return Number(parsed.toFixed(2));
        };

        let length1;
        let length2;

        try {
            length1 = parseLength(
                room1SharedLength,
                'Room 1 shared length'
            );

            length2 = parseLength(
                room2SharedLength,
                'Room 2 shared length'
            );
        } catch (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError.message
            });
        }

        // ------------------------------------------
        // 4. Canonical room ordering
        // ------------------------------------------

        // The smaller RoomID must always be Room1ID.
        // Keep each wall and its side settings together.

        const firstIsCanonical = ids[0] < ids[2];

        const canonical = firstIsCanonical
            ? {
                room1Id: ids[0],
                wall1Id: ids[1],
                length1,
                isOpen1: room1IsOpen,

                room2Id: ids[2],
                wall2Id: ids[3],
                length2,
                isOpen2: room2IsOpen
            }
            : {
                room1Id: ids[2],
                wall1Id: ids[3],
                length1: length2,
                isOpen1: room2IsOpen,

                room2Id: ids[0],
                wall2Id: ids[1],
                length2: length1,
                isOpen2: room1IsOpen
            };

        // ------------------------------------------
        // 5. Verify architect
        // ------------------------------------------

        const architectId = await getArchitectId(
            req.user.userId
        );

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        // ------------------------------------------
        // 6. Verify rooms, walls, design and floor
        // ------------------------------------------

        const validationResult = await pool.request()
            .input(
                'Room1ID',
                sql.Int,
                canonical.room1Id
            )
            .input(
                'Wall1ID',
                sql.Int,
                canonical.wall1Id
            )
            .input(
                'Room2ID',
                sql.Int,
                canonical.room2Id
            )
            .input(
                'Wall2ID',
                sql.Int,
                canonical.wall2Id
            )
            .input(
                'ArchitectID',
                sql.Int,
                architectId
            )
            .query(`
                SELECT
                    R1.RoomID AS Room1ID,
                    R1.FloorID AS Room1FloorID,
                    D1.DesignID AS Room1DesignID,
                    W1.WallID AS Wall1ID,
                    W1.Length AS Wall1Length,

                    R2.RoomID AS Room2ID,
                    R2.FloorID AS Room2FloorID,
                    D2.DesignID AS Room2DesignID,
                    W2.WallID AS Wall2ID,
                    W2.Length AS Wall2Length

                FROM dbo.DesignRooms R1

                INNER JOIN dbo.DesignFloors F1
                    ON F1.FloorID = R1.FloorID

                INNER JOIN dbo.HouseDesigns D1
                    ON D1.DesignID = F1.DesignID

                INNER JOIN dbo.DesignWalls W1
                    ON W1.WallID = @Wall1ID

                INNER JOIN dbo.DesignRooms R2
                    ON R2.RoomID = @Room2ID

                INNER JOIN dbo.DesignFloors F2
                    ON F2.FloorID = R2.FloorID

                INNER JOIN dbo.HouseDesigns D2
                    ON D2.DesignID = F2.DesignID

                INNER JOIN dbo.DesignWalls W2
                    ON W2.WallID = @Wall2ID

                WHERE R1.RoomID = @Room1ID
                  AND R2.RoomID = @Room2ID

                  AND D1.ArchitectID = @ArchitectID
                  AND D2.ArchitectID = @ArchitectID

                  AND D1.DesignID = D2.DesignID

                  AND D1.IsPublished = 0
                  AND D2.IsPublished = 0

                  AND R1.FloorID = W1.FloorID
                  AND R2.FloorID = W2.FloorID

                  AND R1.FloorID = R2.FloorID
            `);

        if (!validationResult.recordset.length) {
            return res.status(400).json({
                success: false,
                message:
                    'Both rooms and their walls must belong to the same floor and unpublished design owned by this architect.'
            });
        }

        const details = validationResult.recordset[0];

        const physicalWall1Length = Number(
            details.Wall1Length
        );

        const physicalWall2Length = Number(
            details.Wall2Length
        );

        if (
            !Number.isFinite(physicalWall1Length) ||
            physicalWall1Length <= 0 ||
            !Number.isFinite(physicalWall2Length) ||
            physicalWall2Length <= 0
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'One or both physical walls have invalid lengths.'
            });
        }

        // ------------------------------------------
        // 7. Validate individual shared lengths
        // ------------------------------------------

        if (
            canonical.length1 !== null &&
            canonical.length1 > physicalWall1Length + 0.001
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'Room 1 shared length cannot exceed its physical wall length.'
            });
        }

        if (
            canonical.length2 !== null &&
            canonical.length2 > physicalWall2Length + 0.001
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'Room 2 shared length cannot exceed its physical wall length.'
            });
        }

        // ------------------------------------------
        // 8. Verify both room-wall memberships
        // ------------------------------------------

        const membershipResult = await pool.request()
            .input(
                'Room1ID',
                sql.Int,
                canonical.room1Id
            )
            .input(
                'Wall1ID',
                sql.Int,
                canonical.wall1Id
            )
            .input(
                'Room2ID',
                sql.Int,
                canonical.room2Id
            )
            .input(
                'Wall2ID',
                sql.Int,
                canonical.wall2Id
            )
            .query(`
                SELECT
                    CASE WHEN EXISTS (
                        SELECT 1
                        FROM dbo.DesignRoomWalls
                        WHERE RoomID = @Room1ID
                          AND WallID = @Wall1ID
                    )
                    THEN 1 ELSE 0 END AS Room1Linked,

                    CASE WHEN EXISTS (
                        SELECT 1
                        FROM dbo.DesignRoomWalls
                        WHERE RoomID = @Room2ID
                          AND WallID = @Wall2ID
                    )
                    THEN 1 ELSE 0 END AS Room2Linked;
            `);

        const memberships = membershipResult.recordset[0];

        if (
            !memberships.Room1Linked ||
            !memberships.Room2Linked
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'Both room-wall relationships must be saved before their shared connection can be saved.'
            });
        }

        // ------------------------------------------
        // 9. Validate aggregate sharing for each wall
        // ------------------------------------------

        const validateWallCapacity = async ({
            wallId,
            proposedLength,
            physicalLength,
            roomLabel
        }) => {
            // Exclude the connection currently being saved.
            // Its old length must not be counted twice.

            const existingResult = await pool.request()
                .input('WallID', sql.Int, wallId)
                .input(
                    'Room1ID',
                    sql.Int,
                    canonical.room1Id
                )
                .input(
                    'Wall1ID',
                    sql.Int,
                    canonical.wall1Id
                )
                .input(
                    'Room2ID',
                    sql.Int,
                    canonical.room2Id
                )
                .input(
                    'Wall2ID',
                    sql.Int,
                    canonical.wall2Id
                )
                .query(`
                    SELECT
                        Room1SharedLength AS SharedLength
                    FROM dbo.DesignSharedWallConnections
                    WHERE Wall1ID = @WallID
                      AND NOT (
                            Room1ID = @Room1ID
                        AND Wall1ID = @Wall1ID
                        AND Room2ID = @Room2ID
                        AND Wall2ID = @Wall2ID
                      )

                    UNION ALL

                    SELECT
                        Room2SharedLength AS SharedLength
                    FROM dbo.DesignSharedWallConnections
                    WHERE Wall2ID = @WallID
                      AND NOT (
                            Room1ID = @Room1ID
                        AND Wall1ID = @Wall1ID
                        AND Room2ID = @Room2ID
                        AND Wall2ID = @Wall2ID
                      );
                `);

            const existingLengths =
                existingResult.recordset.map(row =>
                    row.SharedLength === null
                        ? null
                        : Number(row.SharedLength)
                );

            const hasExistingFullWall = existingLengths.some(
                value => value === null
            );

            const hasExistingPartial = existingLengths.some(
                value => value !== null
            );

            // NULL means full-wall sharing.
            // A full-wall connection cannot coexist with
            // another connection on the same physical wall.

            if (
                proposedLength === null &&
                existingLengths.length > 0
            ) {
                return {
                    valid: false,
                    message:
                        `${roomLabel} already has another shared-wall connection. ` +
                        'Remove the other connection before using full-wall sharing.'
                };
            }

            if (
                proposedLength !== null &&
                hasExistingFullWall
            ) {
                return {
                    valid: false,
                    message:
                        `${roomLabel} already has a full-wall connection. ` +
                        'Remove it before adding a partial shared segment.'
                };
            }

            let existingTotal = 0;

            for (const existingLength of existingLengths) {
                if (
                    !Number.isFinite(existingLength) ||
                    existingLength <= 0
                ) {
                    return {
                        valid: false,
                        message:
                            `${roomLabel} has an invalid existing shared-wall length. Correct it before saving another connection.`
                    };
                }

                existingTotal += existingLength;
            }

            if (proposedLength !== null) {
                const newTotal =
                    existingTotal + proposedLength;

                if (newTotal > physicalLength + 0.001) {
                    const availableLength = Math.max(
                        0,
                        physicalLength - existingTotal
                    );

                    return {
                        valid: false,
                        message:
                            `${roomLabel} would have ${newTotal.toFixed(2)} ft of shared segments, ` +
                            `but its physical wall is only ${physicalLength.toFixed(2)} ft long. ` +
                            `Available shared length is ${availableLength.toFixed(2)} ft.`,
                        availableLength: Number(
                            availableLength.toFixed(2)
                        ),
                        existingSharedLength: Number(
                            existingTotal.toFixed(2)
                        ),
                        requestedLength: proposedLength,
                        physicalWallLength: physicalLength
                    };
                }
            }

            return {
                valid: true,
                totalSharedLength: proposedLength === null
                    ? null
                    : Number(
                        (existingTotal + proposedLength).toFixed(2)
                    )
            };
        };

        const wall1Capacity = await validateWallCapacity({
            wallId: canonical.wall1Id,
            proposedLength: canonical.length1,
            physicalLength: physicalWall1Length,
            roomLabel: 'Room 1 wall'
        });

        if (!wall1Capacity.valid) {
            return res.status(400).json({
                success: false,
                message: wall1Capacity.message,
                details: wall1Capacity
            });
        }

        const wall2Capacity = await validateWallCapacity({
            wallId: canonical.wall2Id,
            proposedLength: canonical.length2,
            physicalLength: physicalWall2Length,
            roomLabel: 'Room 2 wall'
        });

        if (!wall2Capacity.valid) {
            return res.status(400).json({
                success: false,
                message: wall2Capacity.message,
                details: wall2Capacity
            });
        }

        // ------------------------------------------
        // 10. Insert or update the connection
        // ------------------------------------------

        const saveResult = await pool.request()
            .input(
                'Room1ID',
                sql.Int,
                canonical.room1Id
            )
            .input(
                'Wall1ID',
                sql.Int,
                canonical.wall1Id
            )
            .input(
                'Room2ID',
                sql.Int,
                canonical.room2Id
            )
            .input(
                'Wall2ID',
                sql.Int,
                canonical.wall2Id
            )
            .input(
                'Room1SharedLength',
                sql.Decimal(8, 2),
                canonical.length1
            )
            .input(
                'Room1IsOpen',
                sql.Bit,
                canonical.isOpen1
            )
            .input(
                'Room2SharedLength',
                sql.Decimal(8, 2),
                canonical.length2
            )
            .input(
                'Room2IsOpen',
                sql.Bit,
                canonical.isOpen2
            )
            .query(`
                IF EXISTS (
                    SELECT 1
                    FROM dbo.DesignSharedWallConnections
                    WHERE Room1ID = @Room1ID
                      AND Wall1ID = @Wall1ID
                      AND Room2ID = @Room2ID
                      AND Wall2ID = @Wall2ID
                )
                BEGIN
                    UPDATE dbo.DesignSharedWallConnections
                    SET
                        Room1SharedLength = @Room1SharedLength,
                        Room1IsOpen = @Room1IsOpen,
                        Room2SharedLength = @Room2SharedLength,
                        Room2IsOpen = @Room2IsOpen
                    WHERE Room1ID = @Room1ID
                      AND Wall1ID = @Wall1ID
                      AND Room2ID = @Room2ID
                      AND Wall2ID = @Wall2ID;
                END
                ELSE
                BEGIN
                    INSERT INTO dbo.DesignSharedWallConnections (
                        Room1ID,
                        Wall1ID,
                        Room2ID,
                        Wall2ID,
                        Room1SharedLength,
                        Room1IsOpen,
                        Room2SharedLength,
                        Room2IsOpen
                    )
                    VALUES (
                        @Room1ID,
                        @Wall1ID,
                        @Room2ID,
                        @Wall2ID,
                        @Room1SharedLength,
                        @Room1IsOpen,
                        @Room2SharedLength,
                        @Room2IsOpen
                    );
                END;

                SELECT ConnectionID
                FROM dbo.DesignSharedWallConnections
                WHERE Room1ID = @Room1ID
                  AND Wall1ID = @Wall1ID
                  AND Room2ID = @Room2ID
                  AND Wall2ID = @Wall2ID;
            `);

        if (!saveResult.recordset.length) {
            throw new Error(
                'Shared wall connection was not returned after saving.'
            );
        }

        return res.status(200).json({
            success: true,
            message:
                'Shared wall connection saved successfully.',
            connectionId:
                saveResult.recordset[0].ConnectionID
        });

    } catch (error) {
        console.error(
            'Save shared wall connection error:',
            error
        );

        return res.status(500).json({
            success: false,
            message:
                'Unable to save shared wall connection.'
        });
    }
};


module.exports = {
    getArchitectProfile,
    saveArchitectProfile,
    addHouseDesign,
    updateHouseDesign,
    getArchitectDesigns,
    getDesignDetails,
    publishHouseDesign,
    deleteHouseDesign,
    addDesignFloor,
    addDesignRoom,
    addDesignWall,
    addDesignOpening,
    linkRoomWall,
    uploadDesignFile,
    saveDesignBOQ,
    getDesignBOQ,
    calculateDesignBOQ,
    getDesignRoofSlabs,
    saveDesignRoofSlabs,
    downloadDesignFile,
    getPlotOptions,
    updateDesignRoom,
    updateDesignWall,
    updateDesignOpening,
    unlinkRoomWall,
    deleteDesignOpening,
    synchronizeDesignRooms,
    saveDesignBOQBothFloors,
    
    addDesignPillar,
    updateDesignPillar,
    deleteDesignPillar,

    addDesignBeam,
    updateDesignBeam,
    deleteDesignBeam,

    addDesignStaircase,
    updateDesignStaircase,
    deleteDesignStaircase,

    addDesignStairFlight,
    updateDesignStairFlight,
    deleteDesignStairFlight,

    saveSharedWallConnection
};