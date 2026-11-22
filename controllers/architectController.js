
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

        // Validate input data types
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

        // Validate input lengths
        if (
            (qualification && qualification.length > 150) ||
            (officeAddress && officeAddress.length > 300)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Qualification or office address exceeds the allowed length.'
            });
        }

        const pool = await poolPromise;

        // Find the existing architect profile
        const existingProfile = await pool.request()
            .input('UserID', sql.Int, req.user.userId)
            .query(`
                SELECT
                    ArchitectID,
                    Qualification,
                    OfficeAddress
                FROM ArchitectProfiles
                WHERE UserID = @UserID
            `);

        const existing = existingProfile.recordset[0];

        // Preserve omitted fields and allow explicit clearing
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

        const request = pool.request()
            .input('Qualification', sql.NVarChar(150), qualificationValue)
            .input('OfficeAddress', sql.NVarChar(300), addressValue);

        if (existingProfile.recordset.length === 0) {

            // Create a new architect profile
            await request
                .input('UserID', sql.Int, req.user.userId)
                .execute('sp_AddArchitectProfile');

        } else {

            // Update the existing architect profile
            await request
                .input(
                    'ArchitectID',
                    sql.Int,
                    existing.ArchitectID
                )
                .execute('sp_UpdateArchitectProfile');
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

        if (!dimensionId || !designName?.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Plot dimension and design name are required.'
            });
        }

        if (designName.trim().length > 150 ||
            (description && description.length > 500)) {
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

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('DimensionID', sql.Int, dimensionId)
            .input('DesignName', sql.NVarChar(150), designName.trim())
            .input('Description', sql.NVarChar(500), description?.trim() || null)
            .execute('sp_AddHouseDesign');

        return res.status(201).json({
            success: true,
            message: 'House design created successfully.',
            design: result.recordset[0]
        });

    } catch (error) {
        console.error('Add house design error:', error);

        return res.status(400).json({
            success: false,
            message: error.message || 'Unable to create house design.'
        });
    }
};


// Update an existing unpublished house design
const updateHouseDesign = async (req, res) => {
    try {
        const designId = Number(req.params.designId);
        const { dimensionId, designName, description } = req.body;

        if (!Number.isInteger(designId) || designId <= 0 ||
            !dimensionId || !designName?.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Valid design ID, plot dimension and design name are required.'
            });
        }

        if (designName.trim().length > 150 ||
            (description && description.length > 500)) {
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

        const result = await pool.request()
            .input('DesignID', sql.Int, designId)
            .input('ArchitectID', sql.Int, architectId)
            .input('DimensionID', sql.Int, dimensionId)
            .input('DesignName', sql.NVarChar(150), designName.trim())
            .input('Description', sql.NVarChar(500), description?.trim() || null)
            .execute('sp_UpdateHouseDesign');

        return res.status(200).json({
            success: true,
            message: result.recordset[0]?.Message ||
                'House design updated successfully.'
        });

    } catch (error) {
        console.error('Update house design error:', error);

        return res.status(400).json({
            success: false,
            message: error.message || 'Unable to update house design.'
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
            .execute('sp_GetArchitectDesigns');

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

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('DesignID', sql.Int, designId)
            .execute('sp_GetDesignDetails');

        const design = result.recordsets[0]?.[0] || null;

        if (!design) {
            return res.status(404).json({
                success: false,
                message: 'House design not found.'
            });
        }

        // Retrieve uploaded files with their purpose and floor number.
        const filesResult = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('DesignID', sql.Int, designId)
            .query(`
                SELECT
                    df.FileID,
                    df.DesignID,
                    df.FileName,
                    df.FileType,
                    df.FilePurpose,
                    df.FloorNumber,
                    df.UploadedAt,
                    DATALENGTH(df.FileData) AS FileSizeBytes
                FROM DesignFiles df
                INNER JOIN HouseDesigns hd
                    ON df.DesignID = hd.DesignID
                WHERE df.DesignID = @DesignID
                  AND hd.ArchitectID = @ArchitectID
                ORDER BY df.FileID ASC
            `);

        const files = filesResult.recordset.map(file => ({
            ...file,
            FileUrl: `/api/architect/files/${file.FileID}/download?inline=true`
        }));

        return res.status(200).json({
            success: true,
            message: 'House design details retrieved successfully.',
            design,
            floors: result.recordsets[1] || [],
            rooms: result.recordsets[2] || [],
            walls: result.recordsets[3] || [],
            roomWalls: result.recordsets[4] || [],
            openings: result.recordsets[5] || [],
            files
        });

    } catch (error) {
        console.error('Get design details error:', error);

        return res.status(400).json({
            success: false,
            message: error.message || 'Unable to retrieve design details.'
        });
    }
};

// Publish a house design
const publishHouseDesign = async (req, res) => {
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
            .execute('sp_PublishHouseDesign');

        return res.status(200).json({
            success: true,
            message: result.recordset[0]?.Message ||
                'House design published successfully.',
            designId
        });

    } catch (error) {
    console.error('Publish house design error:', error);

    // Handle SQL Server business-rule validation errors
    if (error.number >= 50000 && error.number <= 59999) {
        return res.status(400).json({
            success: false,
            message: 'The design could not be published. Please check its current status and try again.'
        });
    }

    return res.status(500).json({
        success: false,
        message: 'Unable to publish house design. Please try again.'
    });
    }
};


// Delete an unpublished house design
const deleteHouseDesign = async (req, res) => {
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
            .execute('sp_DeleteHouseDesign');

        return res.status(200).json({
            success: true,
            message: result.recordset[0]?.Message ||
                'House design deleted successfully.'
        });

    } catch (error) {
    console.error('Delete house design error:', error);

    if (error.number >= 50000 && error.number <= 59999) {
        return res.status(400).json({
            success: false,
            message: 'The design could not be deleted. It may be published or unavailable.'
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
        const { floorName, floorNumber } = req.body;

        // Validate design ID
        if (!Number.isInteger(designId) || designId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid design ID.'
            });
        }

        // Only Ground Floor (0) and First Floor (1) are allowed
        if (
            !floorName?.trim() ||
            ![0, 1].includes(Number(floorNumber))
        ) {
            return res.status(400).json({
                success: false,
                message: 'Valid floor name and floor number (0 or 1) are required.'
            });
        }

        if (floorName.trim().length > 50) {
            return res.status(400).json({
                success: false,
                message: 'Floor name cannot exceed 50 characters.'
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
            .input('FloorName', sql.NVarChar(50), floorName.trim())
            .input('FloorNumber', sql.Int, Number(floorNumber))
            .execute('sp_AddDesignFloor');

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

        // Validate the floor ID
        if (!Number.isInteger(floorId) || floorId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid floor ID.'
            });
        }

        // Validate required room information
        if (
            !roomName ||
            !roomType ||
            length === undefined ||
            width === undefined ||
            roomName.trim() === '' ||
            roomType.trim() === ''
        ) {
            return res.status(400).json({
                success: false,
                message: 'Room name, length, width, and room type are required.'
            });
        }

        // Validate room dimensions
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

        if (roomName.trim().length > 100 || roomType.trim().length > 50) {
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

        // Execute the room creation stored procedure
        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('FloorID', sql.Int, floorId)
            .input('RoomName', sql.NVarChar(100), roomName.trim())
            .input('Length', sql.Decimal(8, 2), roomLength)
            .input('Width', sql.Decimal(8, 2), roomWidth)
            .input('RoomType', sql.NVarChar(50), roomType.trim())
            .execute('sp_AddDesignRoom');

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
const addDesignWall = async (req, res) => {
    try {
        const floorId = parseInt(req.params.floorId, 10);
        const { wallName, length, height, thickness } = req.body;

        // Validate floor ID
        if (!Number.isInteger(floorId) || floorId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid floor ID.'
            });
        }

        // Validate required dimensions
        if (
            length === undefined ||
            height === undefined ||
            thickness === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: 'Wall length, height, and thickness are required.'
            });
        }

        const wallLength = Number(length);
        const wallHeight = Number(height);
        const wallThickness = Number(thickness);

        if (
            !Number.isFinite(wallLength) || wallLength <= 0 ||
            !Number.isFinite(wallHeight) || wallHeight <= 0 ||
            !Number.isFinite(wallThickness) || wallThickness <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Wall dimensions must be positive numbers.'
            });
        }

        if (wallName && wallName.trim().length > 100) {
            return res.status(400).json({
                success: false,
                message: 'Wall name cannot exceed 100 characters.'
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

        // Execute the wall creation stored procedure
        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('FloorID', sql.Int, floorId)
            .input('WallName', sql.NVarChar(100), wallName?.trim() || null)
            .input('Length', sql.Decimal(8, 2), wallLength)
            .input('Height', sql.Decimal(8, 2), wallHeight)
            .input('Thickness', sql.Decimal(5, 2), wallThickness)
            .execute('sp_AddDesignWall');

        return res.status(201).json({
            success: true,
            message: 'Wall added successfully.',
            wall: result.recordset?.[0] || null
        });

    } catch (error) {
        console.error('Add design wall error:', error);

        return res.status(400).json({
            success: false,
            message: error.message || 'Unable to add wall.'
        });
    }
};


// Add a door or window to an architect's design wall
const addDesignOpening = async (req, res) => {
    try {
        const wallId = parseInt(req.params.wallId, 10);

        const {
            openingType,
            openingName,
            width,
            height,
            position
        } = req.body;

        // Validate wall ID
        if (!Number.isInteger(wallId) || wallId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid wall ID.'
            });
        }

        // Validate required fields
        if (
            !openingType ||
            width === undefined ||
            height === undefined ||
            position === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: 'Opening type, width, height, and position are required.'
            });
        }

        // Validate opening type
        const validType = ['Door', 'Window'];

        if (!validType.includes(openingType)) {
            return res.status(400).json({
                success: false,
                message: 'Opening type must be Door or Window.'
            });
        }

        // Validate dimensions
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

        if (openingName && openingName.trim().length > 100) {
            return res.status(400).json({
                success: false,
                message: 'Opening name cannot exceed 100 characters.'
            });
        }

        const architectId = await getArchitectId(req.user.userId);
        console.log('Logged-in UserID:', req.user.userId);
console.log('Resolved ArchitectID:', architectId);
console.log('Requested WallID:', wallId);
        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const pool = await poolPromise;

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('WallID', sql.Int, wallId)
            .input('OpeningType', sql.NVarChar(30), openingType)
            .input('OpeningName', sql.NVarChar(100), openingName?.trim() || null)
            .input('Width', sql.Decimal(8, 2), openingWidth)
            .input('Height', sql.Decimal(8, 2), openingHeight)
            .input('Position', sql.Decimal(8, 2), openingPosition)
            .execute('sp_AddDesignOpening');

        return res.status(201).json({
            success: true,
            message: 'Door or window added successfully.',
            opening: result.recordset?.[0] || null
        });

    } catch (error) {
        console.error('Add design opening error:', error);

        return res.status(400).json({
            success: false,
            message: error.message || 'Unable to add opening.'
        });
    }
};

const linkRoomWall = async (req, res) => {
    try {
        const roomId = parseInt(req.params.roomId, 10);
        const wallId = parseInt(req.params.wallId, 10);
        const { wallCode } = req.body;

        if (
            !Number.isInteger(roomId) ||
            roomId <= 0 ||
            !Number.isInteger(wallId) ||
            wallId <= 0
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
            .input('WallCode', sql.NVarChar(10), wallCode)
            .execute('sp_LinkRoomWall');

        return res.status(201).json({
            success: true,
            message: result.recordset?.[0]?.Message ||
                'Room and wall linked successfully.'
        });

    } catch (error) {
        console.error('Link Room Wall Error:', error);

        return res.status(400).json({
            success: false,
            message: error.message || 'Failed to link room and wall.'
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

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('DesignID', sql.Int, designId)
            .input('FileName', sql.NVarChar(255), fileName)
            .input('FileType', sql.NVarChar(60), fileType)
            .input('FileData', sql.VarBinary(sql.MAX), buffer)
            .input('FilePurpose', sql.NVarChar(60), purpose)
            .input('FloorNumber', sql.Int, selectedFloorNumber)
            .execute('sp_UploadDesignFile');

        const savedFile = result.recordset?.[0];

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

        // Prevent duplicate material names in the same floor BOQ.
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

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('DesignID', sql.Int, designId)
            .input('FloorNumber', sql.Int, floorNumber)
            .input(
                'Items',
                sql.NVarChar(sql.MAX),
                JSON.stringify(normalizedItems)
            )
            .execute('sp_SaveDesignBOQ');

        return res.status(200).json({
            success: true,
            message: result.recordset?.[0]?.Message ||
                'Floor BOQ saved successfully.',
            boq: {
                designId,
                floorNumber,
                totalItems: normalizedItems.length,
                items: normalizedItems
            }
        });

    } catch (error) {
        console.error('Save design BOQ error:', error);

        if (error.number >= 50000 && error.number <= 59999) {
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
            .execute('sp_GetDesignBOQ');

        const rows = result.recordset || [];

        const groundFloor = rows
            .filter(row => row.FloorNumber === 0 && row.BOQItemID !== null)
            .map(row => ({
                boqItemId: row.BOQItemID,
                material: row.MaterialName,
                quantity: Number(row.RequiredQuantity),
                unit: row.Unit
            }));

        const firstFloor = rows
            .filter(row => row.FloorNumber === 1 && row.BOQItemID !== null)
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

        if (error.number >= 50000 && error.number <= 59999) {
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
        const { roomName, length, width, roomType } = req.body;

        if (!Number.isInteger(roomId) || roomId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid room ID.'
            });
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

        if (roomName.trim().length > 100 || roomType.trim().length > 50) {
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
            .input('RoomName', sql.NVarChar(100), roomName.trim())
            .input('Length', sql.Decimal(8, 2), roomLength)
            .input('Width', sql.Decimal(8, 2), roomWidth)
            .input('RoomType', sql.NVarChar(50), roomType.trim())
            .execute('sp_UpdateDesignRoom');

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
        const { wallName, length, height, thickness } = req.body;

        if (!Number.isInteger(wallId) || wallId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid wall ID.'
            });
        }

        const wallLength = Number(length);
        const wallHeight = Number(height);
        const wallThickness = Number(thickness);

        if (
            !Number.isFinite(wallLength) || wallLength <= 0 ||
            !Number.isFinite(wallHeight) || wallHeight <= 0 ||
            !Number.isFinite(wallThickness) || wallThickness <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Wall dimensions must be positive numbers.'
            });
        }

        if (
            wallName !== undefined &&
            wallName !== null &&
            (typeof wallName !== 'string' || wallName.trim().length > 100)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid wall name. Maximum length is 100 characters.'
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
            .input('WallID', sql.Int, wallId)
            .input('WallName', sql.NVarChar(100), wallName?.trim() || null)
            .input('Length', sql.Decimal(8, 2), wallLength)
            .input('Height', sql.Decimal(8, 2), wallHeight)
            .input('Thickness', sql.Decimal(5, 2), wallThickness)
            .execute('sp_UpdateDesignWall');

        return res.status(200).json({
            success: true,
            message: result.recordset?.[0]?.Message ||
                'Wall updated successfully.',
            wall: result.recordset?.[0] || null
        });

    } catch (error) {
        console.error('Update design wall error:', error);

        if (error.number >= 50000 && error.number <= 59999) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to update wall.'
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
            position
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
            !Number.isFinite(openingWidth) || openingWidth <= 0 ||
            !Number.isFinite(openingHeight) || openingHeight <= 0 ||
            !Number.isFinite(openingPosition) || openingPosition < 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Opening dimensions or position are invalid.'
            });
        }

        if (
            openingName !== undefined &&
            openingName !== null &&
            (typeof openingName !== 'string' || openingName.trim().length > 100)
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

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('OpeningID', sql.Int, openingId)
            .input('OpeningType', sql.NVarChar(30), openingType)
            .input('OpeningName', sql.NVarChar(100), openingName?.trim() || null)
            .input('Width', sql.Decimal(8, 2), openingWidth)
            .input('Height', sql.Decimal(8, 2), openingHeight)
            .input('Position', sql.Decimal(8, 2), openingPosition)
            .execute('sp_UpdateDesignOpening');

        return res.status(200).json({
            success: true,
            message: result.recordset?.[0]?.Message ||
                'Door or window updated successfully.',
            opening: result.recordset?.[0] || null
        });

    } catch (error) {
        console.error('Update design opening error:', error);

        if (error.number >= 50000 && error.number <= 59999) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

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

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('OpeningID', sql.Int, openingId)
            .execute('sp_DeleteDesignOpening');

        return res.status(200).json({
            success: true,
            message: result.recordset?.[0]?.Message ||
                'Door or window deleted successfully.',
            openingId
        });

    } catch (error) {
        console.error('Delete design opening error:', error);

        if (error.number >= 50000 && error.number <= 59999) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to delete door or window.'
        });
    }
};


// Remove an existing room-wall relationship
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
            .execute('sp_UnlinkRoomWall');

        return res.status(200).json({
            success: true,
            message: result.recordset?.[0]?.Message ||
                'Room and wall unlinked successfully.'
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


const synchronizeDesignRooms = async (req, res) => {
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

        const validFloors = floors.every((floor) => {
            if (
                !Number.isInteger(Number(floor.floorId)) ||
                Number(floor.floorId) <= 0 ||
                ![0, 1].includes(Number(floor.floorNumber)) ||
                !Array.isArray(floor.spaces)
            ) {
                return false;
            }

            return floor.spaces.every((space) =>
                typeof space.label === 'string' &&
                space.label.trim().length > 0 &&
                space.label.trim().length <= 50 &&
                Number.isInteger(Number(space.count)) &&
                Number(space.count) >= 0 &&
                Number(space.count) <= 50
            );
        });

        if (!validFloors) {
            return res.status(400).json({
                success: false,
                message: 'Invalid floor or room category information.'
            });
        }

        const floorNumbers = floors.map(
            floor => Number(floor.floorNumber)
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

        const architectId = await getArchitectId(req.user.userId);

        if (!architectId) {
            return res.status(404).json({
                success: false,
                message: 'Architect profile not found.'
            });
        }

        const normalizedFloors = floors.map((floor) => ({
            floorId: Number(floor.floorId),
            floorNumber: Number(floor.floorNumber),
            spaces: floor.spaces.map((space) => ({
                label: space.label.trim(),
                count: Number(space.count)
            }))
        }));

        const pool = await poolPromise;

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('DesignID', sql.Int, designId)
            .input(
                'Floors',
                sql.NVarChar(sql.MAX),
                JSON.stringify(normalizedFloors)
            )
            .execute('sp_SynchronizeDesignRooms');

        return res.status(200).json({
            success: true,
            message: result.recordset?.[0]?.Message ||
                'Room counts synchronized successfully.',
            designId
        });

    } catch (error) {
        console.error('Synchronize design rooms error:', error);

        if (error.number >= 50000 && error.number <= 59999) {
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

        // Remove rows without a quantity.
        // A row with a quantity must have a material and unit.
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

        const pool = await poolPromise;

        const result = await pool.request()
            .input('ArchitectID', sql.Int, architectId)
            .input('DesignID', sql.Int, designId)
            .input(
                'Items',
                sql.NVarChar(sql.MAX),
                JSON.stringify({
                    groundFloor: normalizedGroundFloor,
                    firstFloor: normalizedFirstFloor,
                })
            )
            .execute('sp_SaveDesignBOQBothFloors');

        return res.status(200).json({
            success: true,
            message: 'Design BOQ saved successfully.',
            designId,
            groundFloorCount: normalizedGroundFloor.length,
            firstFloorCount: normalizedFirstFloor.length,
        });

    } catch (error) {
        console.error('Save Design BOQ Both Floors Error:', error);

        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to save design BOQ.',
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
    saveDesignBOQBothFloors
};