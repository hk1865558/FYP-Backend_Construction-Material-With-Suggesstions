// Load environment variables
require('dotenv').config();

// Import required packages
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

// Import SQL Server connection
const { poolPromise } = require('./config/db');

// Import routes
const authRoutes = require('./routes/authRoutes');
const architectRoutes = require('./routes/architectRoutes');
const architectFinishingRoutes = require('./routes/architectFinishingRoutes');
const customerRoutes = require('./routes/customerRoutes');
const vendorRoutes = require('./routes/vendorRoutes');

// Create Express application
const app = express();

// Apply middleware (cross-platform ready for React JS, Next.js, React Native, iOS)
app.use(
    helmet({
        crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
);
app.use(
    cors({
        origin: true,
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
    })
);
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Welcome & Health API route
app.get('/', (req, res) => {
    res.status(200).json({
        success: true,
        message: 'Welcome to BuildMate API',
        version: '2.0.0',
        modules: ['Auth', 'Architect', 'Customer', 'Vendor'],
    });
});

app.get('/api/health', async (req, res) => {
    try {
        await poolPromise;
        return res.status(200).json({ success: true, status: 'ok', database: 'connected' });
    } catch (error) {
        return res.status(500).json({ success: false, status: 'error', message: error.message });
    }
});

// Public catalog endpoints (useful for registration & cross-platform clients)
app.get('/api/catalog/categories', async (req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request().query(`
            SELECT CategoryID AS categoryId, CategoryName AS categoryName, Description AS description
            FROM dbo.MaterialCategories
            WHERE IsActive = 1
            ORDER BY CategoryID;
        `);
        return res.status(200).json({
            success: true,
            categories: result.recordset || [],
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve material categories.',
        });
    }
});

// Connect API routes
app.use('/api/auth', authRoutes);
app.use('/api/architect', architectRoutes);
app.use('/api/architect', architectFinishingRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/vendor', vendorRoutes);

// JSON 404 fallback
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: `Endpoint not found: ${req.method} ${req.originalUrl}`,
    });
});

// Start server after database connection
const startServer = async () => {
    try {
        await poolPromise;

        const PORT = process.env.PORT || 5000;

        app.listen(PORT, () => {
            console.log(`BuildMate API running at http://localhost:${PORT}`);
        });
    } catch (error) {
        console.error('Unable to start BuildMate API:', error.message);
        process.exit(1);
    }
};

startServer();
