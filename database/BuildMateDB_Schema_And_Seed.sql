-- ============================================================================
-- BuildMateDB Schema Enhancements & Initial Material/Vendor Seed Script
-- Compatible with SQL Server 2019+ / SQLEXPRESS
-- Safe to re-run (idempotent)
-- ============================================================================

USE BuildMateDB;
GO

-- 1. Location & Vendor metadata columns for Nearest + Lowest-Price Suggestion
IF COL_LENGTH('dbo.CustomerProfiles', 'Latitude') IS NULL
    ALTER TABLE dbo.CustomerProfiles ADD Latitude DECIMAL(9, 6) NULL;
IF COL_LENGTH('dbo.CustomerProfiles', 'Longitude') IS NULL
    ALTER TABLE dbo.CustomerProfiles ADD Longitude DECIMAL(9, 6) NULL;
GO

IF COL_LENGTH('dbo.VendorProfiles', 'Latitude') IS NULL
    ALTER TABLE dbo.VendorProfiles ADD Latitude DECIMAL(9, 6) NULL;
IF COL_LENGTH('dbo.VendorProfiles', 'Longitude') IS NULL
    ALTER TABLE dbo.VendorProfiles ADD Longitude DECIMAL(9, 6) NULL;
IF COL_LENGTH('dbo.VendorProfiles', 'PrimaryCategoryID') IS NULL
    ALTER TABLE dbo.VendorProfiles ADD PrimaryCategoryID INT NULL;
IF COL_LENGTH('dbo.VendorProfiles', 'DeliveryBaseCharge') IS NULL
    ALTER TABLE dbo.VendorProfiles ADD DeliveryBaseCharge DECIMAL(12, 2) NOT NULL CONSTRAINT DF_VendorProfiles_DeliveryBaseCharge DEFAULT (500);
GO

-- 2. ProjectFloors structural settings
IF COL_LENGTH('dbo.ProjectFloors', 'WallHeight') IS NULL
    ALTER TABLE dbo.ProjectFloors ADD WallHeight DECIMAL(8, 2) NULL;
IF COL_LENGTH('dbo.ProjectFloors', 'NormalWallThickness') IS NULL
    ALTER TABLE dbo.ProjectFloors ADD NormalWallThickness DECIMAL(5, 2) NULL;
GO

-- 3. Customer Project Roof Slabs
IF OBJECT_ID('dbo.ProjectRoofSlabs', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.ProjectRoofSlabs (
        ProjectRoofSlabID INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        ProjectFloorID INT NOT NULL,
        Length DECIMAL(10, 2) NOT NULL,
        Width DECIMAL(10, 2) NOT NULL,
        SteelDiameter INT NOT NULL,
        SlabThickness DECIMAL(5, 2) NOT NULL,
        SteelSpacing DECIMAL(5, 2) NOT NULL,
        CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ProjectRoofSlabs_CreatedAt DEFAULT (SYSDATETIME()),
        UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_ProjectRoofSlabs_UpdatedAt DEFAULT (SYSDATETIME()),
        CONSTRAINT FK_ProjectRoofSlabs_ProjectFloors FOREIGN KEY (ProjectFloorID) REFERENCES dbo.ProjectFloors(ProjectFloorID)
    );
END
GO

-- 4. Customer Project Room Finishing & Fittings
IF OBJECT_ID('dbo.ProjectRoomFinishing', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.ProjectRoomFinishing (
        ProjectRoomFinishingID INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        ProjectFloorID INT NOT NULL,
        ProjectRoomID INT NOT NULL,
        FlooringMaterial NVARCHAR(80) NULL,
        SkirtingMaterial NVARCHAR(80) NULL,
        WallTileMaterial NVARCHAR(80) NULL,
        WallTileHeight DECIMAL(10, 2) NULL,
        PlasterRequired BIT NOT NULL CONSTRAINT DF_ProjectRoomFinishing_Plaster DEFAULT (1),
        PlasterHeight DECIMAL(10, 2) NULL,
        CeilingType NVARCHAR(100) NULL,
        WallPaint NVARCHAR(50) NULL,
        DoorMaterial NVARCHAR(80) NULL,
        DoorPaint NVARCHAR(80) NULL,
        WindowMaterial NVARCHAR(80) NULL,
        WindowPaint NVARCHAR(80) NULL,
        WindowGrid BIT NULL,
        GlassType NVARCHAR(80) NULL,
        Lights INT NULL,
        Fans INT NULL,
        Switches INT NULL,
        Sockets INT NULL,
        ExhaustFans INT NULL,
        ToiletQuantity INT NULL,
        ToiletType NVARCHAR(100) NULL,
        WashBasinQuantity INT NULL,
        WashBasinType NVARCHAR(100) NULL,
        ShowerQuantity INT NULL,
        ShowerType NVARCHAR(100) NULL,
        KitchenSinkQuantity INT NULL,
        KitchenSinkType NVARCHAR(100) NULL,
        UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_ProjectRoomFinishing_UpdatedAt DEFAULT (SYSDATETIME()),
        CONSTRAINT FK_ProjectRoomFinishing_Floors FOREIGN KEY (ProjectFloorID) REFERENCES dbo.ProjectFloors(ProjectFloorID),
        CONSTRAINT FK_ProjectRoomFinishing_Rooms FOREIGN KEY (ProjectRoomID) REFERENCES dbo.ProjectRooms(ProjectRoomID)
    );
END
GO

-- 5. BOQVersions & BOQItems bill refresh + floor tracking columns
IF COL_LENGTH('dbo.BOQVersions', 'SuggestedVendorID') IS NULL
    ALTER TABLE dbo.BOQVersions ADD SuggestedVendorID INT NULL;
IF COL_LENGTH('dbo.BOQVersions', 'LastRefreshedAt') IS NULL
    ALTER TABLE dbo.BOQVersions ADD LastRefreshedAt DATETIME2 NULL;
IF COL_LENGTH('dbo.BOQVersions', 'SuggestionReason') IS NULL
    ALTER TABLE dbo.BOQVersions ADD SuggestionReason NVARCHAR(500) NULL;
GO

IF COL_LENGTH('dbo.BOQItems', 'FloorNumber') IS NULL
    ALTER TABLE dbo.BOQItems ADD FloorNumber INT NULL;
IF COL_LENGTH('dbo.BOQItems', 'BillSection') IS NULL
    ALTER TABLE dbo.BOQItems ADD BillSection NVARCHAR(30) NULL;
IF COL_LENGTH('dbo.BOQItems', 'PreviousUnitRate') IS NULL
    ALTER TABLE dbo.BOQItems ADD PreviousUnitRate DECIMAL(14, 2) NULL;
GO

-- 5b. ProjectWalls, ProjectRoomWalls, ProjectSharedWallConnections & full ProjectRoomFinishing fields
IF COL_LENGTH('dbo.ProjectWalls', 'SharedThickness') IS NULL
    ALTER TABLE dbo.ProjectWalls ADD SharedThickness DECIMAL(5, 2) NULL;
GO

IF COL_LENGTH('dbo.ProjectRoomWalls', 'WallCode') IS NULL
    ALTER TABLE dbo.ProjectRoomWalls ADD WallCode NVARCHAR(10) NULL;
IF COL_LENGTH('dbo.ProjectRoomWalls', 'SharedLength') IS NULL
    ALTER TABLE dbo.ProjectRoomWalls ADD SharedLength DECIMAL(8, 2) NULL;
IF COL_LENGTH('dbo.ProjectRoomWalls', 'IsOpen') IS NULL
    ALTER TABLE dbo.ProjectRoomWalls ADD IsOpen BIT NOT NULL CONSTRAINT DF_ProjectRoomWalls_IsOpen DEFAULT (0);
GO

IF OBJECT_ID('dbo.ProjectSharedWallConnections', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.ProjectSharedWallConnections (
        ConnectionID INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        VersionID INT NOT NULL,
        Room1ID INT NOT NULL,
        Wall1ID INT NOT NULL,
        Room2ID INT NOT NULL,
        Wall2ID INT NOT NULL,
        Room1SharedLength DECIMAL(8, 2) NULL,
        Room1IsOpen BIT NOT NULL CONSTRAINT DF_ProjectSharedWall_R1Open DEFAULT (0),
        Room2SharedLength DECIMAL(8, 2) NULL,
        Room2IsOpen BIT NOT NULL CONSTRAINT DF_ProjectSharedWall_R2Open DEFAULT (0),
        CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ProjectSharedWall_CreatedAt DEFAULT (SYSDATETIME()),
        CONSTRAINT FK_ProjectSharedWall_Versions FOREIGN KEY (VersionID) REFERENCES dbo.DesignVersions(VersionID),
        CONSTRAINT FK_ProjectSharedWall_Room1 FOREIGN KEY (Room1ID) REFERENCES dbo.ProjectRooms(ProjectRoomID),
        CONSTRAINT FK_ProjectSharedWall_Room2 FOREIGN KEY (Room2ID) REFERENCES dbo.ProjectRooms(ProjectRoomID),
        CONSTRAINT FK_ProjectSharedWall_Wall1 FOREIGN KEY (Wall1ID) REFERENCES dbo.ProjectWalls(ProjectWallID),
        CONSTRAINT FK_ProjectSharedWall_Wall2 FOREIGN KEY (Wall2ID) REFERENCES dbo.ProjectWalls(ProjectWallID)
    );
END
GO

IF COL_LENGTH('dbo.ProjectRoomFinishing', 'HandBidetQuantity') IS NULL
    ALTER TABLE dbo.ProjectRoomFinishing ADD
        HandBidetQuantity INT NULL,
        HandBidetType NVARCHAR(100) NULL,
        BathroomTapsQuantity INT NULL,
        BathroomTapsType NVARCHAR(100) NULL,
        KitchenPlatformLength DECIMAL(8, 2) NULL,
        KitchenPlatformMaterial NVARCHAR(80) NULL,
        CabinetBaseLength DECIMAL(8, 2) NULL,
        CabinetWallLength DECIMAL(8, 2) NULL,
        CabinetMaterial NVARCHAR(80) NULL,
        CabinetFinish NVARCHAR(80) NULL,
        KitchenTapsQuantity INT NULL,
        KitchenTapsType NVARCHAR(100) NULL,
        LightType NVARCHAR(80) NULL,
        LightWire NVARCHAR(80) NULL,
        SocketWire NVARCHAR(80) NULL;
GO

IF COL_LENGTH('dbo.BOQVersions', 'BillScope') IS NULL
    ALTER TABLE dbo.BOQVersions ADD BillScope NVARCHAR(20) NOT NULL CONSTRAINT DF_BOQVersions_BillScope DEFAULT ('gray');
GO

-- 6. Vendor custom material support: MaterialCategories already seeded (1..11)
-- Seed standard Materials if missing
IF NOT EXISTS (SELECT 1 FROM dbo.Materials WHERE MaterialName = 'Bricks')
BEGIN
    INSERT INTO dbo.Materials (CategoryID, MaterialName, Specification, Unit, Description, IsActive)
    VALUES
    -- Gray Structure
    (2,  'Bricks',                  'Standard 9 x 4.5 x 3 in Clay Bricks',     'Pcs',       'First/Second/Third class kiln bricks for masonry', 1),
    (3,  'Cement',                  'OPC 50 Kg Bag',                            'Bags',      'Ordinary Portland Cement 50kg standard bag', 1),
    (4,  'Sand',                    'Ravi / Lawrencepur Construction Sand',     'Cft',       'Washed fine aggregate sand for mortar & plaster', 1),
    (5,  'Crush',                   'Margalla / Sargodha Crushed Aggregate',    'Cft',       'Graded stone aggregate (Bajri) for RCC concrete', 1),
    (1,  'Steel',                   'Deformed Steel Rebar Grade 60/40',         'Kg',        'Ribbed reinforcement steel bars', 1),

    -- Finishing - Tiles & Flooring
    (6,  'Tile 2'' x 2''',          'Porcelain / Ceramic Floor Tile 2x2 ft',     'sq ft',     'Main room floor tiling', 1),
    (6,  'Tile 1'' x 1'' anti-skid','Bathroom Anti-Skid Floor Tile 1x1 ft',     'sq ft',     'Wet area floor tiling', 1),
    (6,  'Marble (local)',          'Polished Local Marble Slabs',              'sq ft',     'Natural marble flooring & skirting', 1),
    (6,  'Wall tile 8" x 12"',      'Ceramic Bathroom Wall Tile',               'sq ft',     'Bathroom & kitchen glazed wall tile', 1),
    (6,  'Wall tile 12" x 18"',     'Large Format Ceramic Wall Tile',           'sq ft',     'Modern bathroom & kitchen wall tile', 1),

    -- Finishing - Paint & Ceiling
    (8,  'Emulsion',                'Interior Matt Wall Emulsion',              'sq ft',     'Interior wall and ceiling emulsion paint', 1),
    (8,  'Distemper',               'Interior Economy Distemper',               'sq ft',     'Standard interior wall distemper paint', 1),
    (8,  'Weather-shield paint',    'Exterior Weather-Resistant Coat',          'sq ft',     'Exterior facade weather shield paint', 1),
    (8,  'Plaster & fall ceiling',  'Gypsum Board / POP False Ceiling',         'sq ft',     'False ceiling panels and framing', 1),

    -- Finishing - Wood & Aluminium
    (7,  'Wood Door',               'Solid / Semi-Solid Timber Door',           'pcs',       'Standard interior/exterior wooden door shutter', 1),
    (11, 'Aluminium Door',          'Anodized / Powder Coated Aluminium Door',  'pcs',       'Moisture-resistant bathroom/terrace aluminium door', 1),
    (11, 'Aluminium Window',        'Sliding Aluminium Frame with Glass',       'pcs',       'Glazed sliding aluminium window unit', 1),

    -- Finishing - Sanitary
    (10, 'Western Commode',         'Ceramic One/Two-Piece Commode',            'pcs',       'Bathroom ceramic WC commode', 1),
    (10, 'Wash Basin',              'Ceramic Pedestal / Wall-Mounted Basin',    'pcs',       'Bathroom ceramic wash basin', 1),
    (10, 'Shower & Mixer Set',      'Brass Chrome Shower & Mixer Tap Set',      'pcs',       'Bathroom concealed/exposed shower & mixer', 1),
    (10, 'Kitchen Sink',            'Stainless Steel Single/Double Bowl Sink',  'pcs',       'Kitchen stainless steel sink unit', 1),

    -- Finishing - Electrical
    (9,  'Panel Light',             'LED Recessed Panel Light 12W-18W',         'pcs',       'Energy-efficient ceiling LED panel light', 1),
    (9,  'Ceiling Fan',             '56" Copper Winding Ceiling Fan',           'pcs',       'Standard 56 inch ceiling fan', 1),
    (9,  'Switches & Sockets',      'Modular Switch / Power Socket Unit',       'pcs',       'Wall switches and power sockets', 1);
END
GO

-- 7. Seed Class A, Class B, Class C for every Material
INSERT INTO dbo.MaterialQualities (MaterialID, QualityName, QualityDescription, IsActive)
SELECT M.MaterialID, Q.QualityName, Q.QualityDescription, 1
FROM dbo.Materials M
CROSS JOIN (
    VALUES
        ('Class A', 'Premium Grade-A material with highest durability and finish'),
        ('Class B', 'Standard Grade-B balanced cost and reliable quality'),
        ('Class C', 'Economy Grade-C budget-friendly construction material')
) AS Q(QualityName, QualityDescription)
WHERE NOT EXISTS (
    SELECT 1
    FROM dbo.MaterialQualities MQ
    WHERE MQ.MaterialID = M.MaterialID
      AND MQ.QualityName = Q.QualityName
);
GO

-- 8. Unify Bricks, Cement, Sand & Crush under ONE Category (CategoryID = 2)
-- All other categories remain separate (Steel, Tiles, Wood, Paint, Electrical, Sanitary, Aluminium)
UPDATE dbo.MaterialCategories
SET CategoryName = 'Bricks, Cement, Sand & Crush',
    Description = 'Masonry & concrete essentials: Bricks, Cement, Sand and Crush aggregate',
    IsActive = 1
WHERE CategoryID = 2;

UPDATE dbo.Materials
SET CategoryID = 2
WHERE MaterialName IN ('Bricks', 'Cement', 'Sand', 'Crush');

UPDATE dbo.VendorProfiles
SET PrimaryCategoryID = 2
WHERE PrimaryCategoryID IN (3, 4, 5);

UPDATE dbo.MaterialCategories
SET IsActive = 0
WHERE CategoryID IN (3, 4, 5);
GO

-- 9. Vendor Vehicles table & Deliveries assignment enhancements
IF OBJECT_ID('dbo.VendorVehicles', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.VendorVehicles (
        VehicleID INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        VendorID INT NOT NULL,
        VehicleName NVARCHAR(100) NOT NULL,
        VehicleType NVARCHAR(60) NOT NULL,
        VehicleNumber NVARCHAR(40) NOT NULL,
        DriverName NVARCHAR(100) NOT NULL,
        DriverPhone NVARCHAR(20) NOT NULL,
        Capacity NVARCHAR(80) NULL,
        IsAvailable BIT NOT NULL CONSTRAINT DF_VendorVehicles_Avail DEFAULT (1),
        IsActive BIT NOT NULL CONSTRAINT DF_VendorVehicles_Active DEFAULT (1),
        CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_VendorVehicles_CreatedAt DEFAULT (SYSDATETIME()),
        UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_VendorVehicles_UpdatedAt DEFAULT (SYSDATETIME()),
        CONSTRAINT FK_VendorVehicles_VendorProfiles FOREIGN KEY (VendorID) REFERENCES dbo.VendorProfiles(VendorID)
    );
END
GO

IF COL_LENGTH('dbo.Deliveries', 'VehicleID') IS NULL
    ALTER TABLE dbo.Deliveries ADD VehicleID INT NULL;
IF COL_LENGTH('dbo.Deliveries', 'VehicleName') IS NULL
    ALTER TABLE dbo.Deliveries ADD VehicleName NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.Deliveries', 'DeliveryTimeSlot') IS NULL
    ALTER TABLE dbo.Deliveries ADD DeliveryTimeSlot NVARCHAR(80) NULL;
GO

-- 10. Vendor Labor Pricing (Dehari / Daily Wage & Theka / Contract)
IF OBJECT_ID('dbo.VendorLaborRates', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.VendorLaborRates (
        VendorLaborRateID INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        VendorID INT NOT NULL,
        CategoryID INT NOT NULL,
        WorkScope NVARCHAR(20) NOT NULL,
        DehariRatePerDay DECIMAL(12, 2) NOT NULL CONSTRAINT DF_VLR_Dehari DEFAULT (0),
        DehariHelperRatePerDay DECIMAL(12, 2) NOT NULL CONSTRAINT DF_VLR_Helper DEFAULT (0),
        ThekaRatePerSqFt DECIMAL(12, 2) NOT NULL CONSTRAINT DF_VLR_Theka DEFAULT (0),
        ThekaUnitLabel NVARCHAR(40) NOT NULL CONSTRAINT DF_VLR_Unit DEFAULT ('sq ft'),
        Notes NVARCHAR(300) NULL,
        IsAvailable BIT NOT NULL CONSTRAINT DF_VLR_Avail DEFAULT (1),
        UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_VLR_UpdatedAt DEFAULT (SYSDATETIME()),
        CONSTRAINT FK_VendorLaborRates_Vendor FOREIGN KEY (VendorID) REFERENCES dbo.VendorProfiles(VendorID),
        CONSTRAINT FK_VendorLaborRates_Category FOREIGN KEY (CategoryID) REFERENCES dbo.MaterialCategories(CategoryID)
    );
END
GO

-- 11. Customer Project Labor Selections (Gray Structure vs Finishing, Floor-Wise)
IF OBJECT_ID('dbo.ProjectLaborSelections', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.ProjectLaborSelections (
        ProjectLaborID INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        ProjectID INT NOT NULL,
        VersionID INT NOT NULL,
        WorkScope NVARCHAR(20) NOT NULL,
        FloorNumber INT NOT NULL,
        LaborMode NVARCHAR(20) NOT NULL CONSTRAINT DF_PLS_Mode DEFAULT ('None'),
        SelectedVendorID INT NULL,
        WorkersCount INT NOT NULL CONSTRAINT DF_PLS_Workers DEFAULT (1),
        DaysCount INT NOT NULL CONSTRAINT DF_PLS_Days DEFAULT (1),
        HelperCount INT NOT NULL CONSTRAINT DF_PLS_Helpers DEFAULT (0),
        AreaSqFt DECIMAL(12, 2) NULL,
        AppliedRate DECIMAL(12, 2) NOT NULL CONSTRAINT DF_PLS_Rate DEFAULT (0),
        CalculatedAmount DECIMAL(14, 2) NOT NULL CONSTRAINT DF_PLS_Amt DEFAULT (0),
        UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_PLS_UpdatedAt DEFAULT (SYSDATETIME()),
        CONSTRAINT FK_PLS_Projects FOREIGN KEY (ProjectID) REFERENCES dbo.CustomerProjects(ProjectID),
        CONSTRAINT FK_PLS_Versions FOREIGN KEY (VersionID) REFERENCES dbo.DesignVersions(VersionID)
    );
END
GO

IF COL_LENGTH('dbo.BOQVersions', 'GrayLaborCost') IS NULL
    ALTER TABLE dbo.BOQVersions ADD GrayLaborCost DECIMAL(14, 2) NOT NULL CONSTRAINT DF_BOQV_GrayLabor DEFAULT (0);
IF COL_LENGTH('dbo.BOQVersions', 'FinishingLaborCost') IS NULL
    ALTER TABLE dbo.BOQVersions ADD FinishingLaborCost DECIMAL(14, 2) NOT NULL CONSTRAINT DF_BOQV_FinLabor DEFAULT (0);
IF COL_LENGTH('dbo.BOQVersions', 'TotalLaborCost') IS NULL
    ALTER TABLE dbo.BOQVersions ADD TotalLaborCost DECIMAL(14, 2) NOT NULL CONSTRAINT DF_BOQV_TotalLabor DEFAULT (0);
IF COL_LENGTH('dbo.BOQVersions', 'TotalDeliveryCharges') IS NULL
    ALTER TABLE dbo.BOQVersions ADD TotalDeliveryCharges DECIMAL(14, 2) NOT NULL CONSTRAINT DF_BOQV_TotalDel DEFAULT (0);
GO
