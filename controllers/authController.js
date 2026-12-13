
// Import required packages
const argon2 = require('argon2');
const jwt = require('jsonwebtoken');
const { sql, poolPromise } = require('../config/db');

const crypto = require('crypto');
const nodemailer = require('nodemailer');

// Check the required registration fields
const validateRegistration = (data, role) => {
    const { fullName, email, password } = data;

    if (!fullName || !email || !password) {
        return 'Full name, email, and password are required.';
    }

    if (fullName.trim().length > 100) {
        return 'Full name cannot exceed 100 characters.';
    }

    if (email.trim().length > 150) {
        return 'Email cannot exceed 150 characters.';
    }

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(email.trim())) {
        return 'Please enter a valid email address.';
    }

    if (password.length < 8) {
        return 'Password must contain at least 8 characters.';
    }

    const passwordPattern =
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/;

    if (!passwordPattern.test(password)) {
        return 'Password must contain uppercase, lowercase, a number, and a special character.';
    }

    // Validate role-specific required fields
    if (role === 'Vendor' && !data.shopName?.trim()) {
        return 'Shop name is required for vendor registration.';
    }
    if (role === 'Vendor' && (!data.primaryCategoryId || !Number.isInteger(Number(data.primaryCategoryId)) || Number(data.primaryCategoryId) <= 0)) {
        return 'Please select your primary material category.';
    }

    return null;
};

// Define profile insertion queries for each role
const profileQueries = {
    Customer: `
        INSERT INTO dbo.CustomerProfiles (UserID, City, Address)
        VALUES (@UserID, @City, @Address);
    `,

    Vendor: `
        INSERT INTO dbo.VendorProfiles
            (UserID, ShopName, ShopAddress, City, Description, PrimaryCategoryID, DeliveryBaseCharge, Latitude, Longitude)
        VALUES
            (@UserID, @ShopName, @ShopAddress, @City, @Description, @PrimaryCategoryID, @DeliveryBaseCharge, @Latitude, @Longitude);
    `,

    Architect: `
        INSERT INTO dbo.ArchitectProfiles
            (UserID, Qualification, OfficeAddress)
        VALUES
            (@UserID, @Qualification, @OfficeAddress);
    `
};

// Register a customer, vendor, or architect
const register = (role) => async (req, res) => {
    let transaction;
    let transactionStarted = false;

    try {
        const validationError = validateRegistration(req.body, role);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        // Get the connected SQL Server pool
        const pool = await poolPromise;

        // Start a transaction so both inserts succeed or fail together
        transaction = new sql.Transaction(pool);
        await transaction.begin();
        transactionStarted = true;

        // Check whether the email already exists
        const emailCheck = await new sql.Request(transaction)
            .input('Email', sql.NVarChar(150), req.body.email.trim())
            .query(`
                SELECT UserID
                FROM dbo.Users
                WHERE Email = @Email;
            `);

        if (emailCheck.recordset.length > 0) {
            await transaction.rollback();
            transactionStarted = false;

            return res.status(409).json({
                success: false,
                message: 'An account with this email already exists.'
            });
        }

        // Find the role by its actual database name
        const roleResult = await new sql.Request(transaction)
            .input('RoleName', sql.NVarChar(60), role)
            .query(`
                SELECT RoleID
                FROM dbo.Roles
                WHERE RoleName = @RoleName;
            `);

        if (roleResult.recordset.length === 0) {
            throw new Error(`Role '${role}' was not found in the database.`);
        }

        const roleID = roleResult.recordset[0].RoleID;

        // Hash the password before saving it
        const passwordHash = await argon2.hash(req.body.password);

        // Insert the main user account
        const userResult = await new sql.Request(transaction)
            .input('RoleID', sql.Int, roleID)
            .input('FullName', sql.NVarChar(100), req.body.fullName.trim())
            .input('Email', sql.NVarChar(150), req.body.email.trim())
            .input('PasswordHash', sql.NVarChar(255), passwordHash)
            .input('Phone', sql.NVarChar(20), req.body.phone?.trim() || null)
            .query(`
                INSERT INTO dbo.Users
                    (RoleID, FullName, Email, PasswordHash, Phone)
                OUTPUT INSERTED.UserID
                VALUES
                    (@RoleID, @FullName, @Email, @PasswordHash, @Phone);
            `);

        const userID = userResult.recordset[0].UserID;

        // Insert the matching role-specific profile
        const profileRequest = new sql.Request(transaction)
            .input('UserID', sql.Int, userID);

        if (role === 'Customer') {
            profileRequest
                .input('City', sql.NVarChar(100), req.body.city?.trim() || null)
                .input('Address', sql.NVarChar(300), req.body.address?.trim() || null);
        }

        if (role === 'Vendor') {
            const catRes = await new sql.Request(transaction)
                .input('CategoryID', sql.Int, Number(req.body.primaryCategoryId))
                .query(`SELECT CategoryID, CategoryName FROM dbo.MaterialCategories WHERE CategoryID = @CategoryID AND IsActive = 1;`);
            if (catRes.recordset.length === 0) {
                await transaction.rollback();
                transactionStarted = false;
                return res.status(400).json({
                    success: false,
                    message: 'Invalid or inactive material category selected.'
                });
            }
            req._vendorCategoryName = catRes.recordset[0].CategoryName;

            profileRequest
                .input('ShopName', sql.NVarChar(150), req.body.shopName.trim())
                .input('ShopAddress', sql.NVarChar(300), req.body.shopAddress?.trim() || null)
                .input('City', sql.NVarChar(100), req.body.city?.trim() || null)
                .input('Description', sql.NVarChar(500), req.body.description?.trim() || null)
                .input('PrimaryCategoryID', sql.Int, Number(req.body.primaryCategoryId))
                .input('DeliveryBaseCharge', sql.Decimal(12, 2), req.body.deliveryBaseCharge != null ? Math.max(0, Number(req.body.deliveryBaseCharge)) : 500)
                .input('Latitude', sql.Decimal(9, 6), req.body.latitude != null ? Number(req.body.latitude) : null)
                .input('Longitude', sql.Decimal(9, 6), req.body.longitude != null ? Number(req.body.longitude) : null);
        }

        if (role === 'Architect') {
            profileRequest
                .input('Qualification', sql.NVarChar(150), req.body.qualification?.trim() || null)
                .input('OfficeAddress', sql.NVarChar(300), req.body.officeAddress?.trim() || null);
        }

        await profileRequest.query(profileQueries[role]);

        // Save both records permanently
        await transaction.commit();
        transactionStarted = false;

        // Create a login token
        const token = jwt.sign(
            {
                userId: userID,
                role: role
            },
            process.env.JWT_SECRET,
            {
                expiresIn: process.env.JWT_EXPIRES_IN || '1d'
            }
        );

        return res.status(201).json({
            success: true,
            message: `${role} account registered successfully.`,
            token,
            user: {
                userId: userID,
                fullName: req.body.fullName.trim(),
                email: req.body.email.trim(),
                role,
                ...(role === 'Vendor'
                    ? {
                          shopName: req.body.shopName.trim(),
                          primaryCategoryId: Number(req.body.primaryCategoryId),
                          primaryCategoryName: req._vendorCategoryName || null,
                      }
                    : {}),
            }
        });

    } catch (error) {
        // Roll back incomplete registration
        if (transactionStarted && transaction) {
            await transaction.rollback();
        }

        console.error('Registration error:', error.message);

        // Handle a duplicate email if another request inserted it first
        if (error.number === 2627 || error.number === 2601) {
            return res.status(409).json({
                success: false,
                message: 'An account with this email already exists.'
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Registration failed. Please try again.'
        });
    }
};

// Export registration handlers

// Log in a customer, vendor, or architect (supports email or phone number)
const login = async (req, res) => {
    try {
        const rawIdentifier = req.body.identifier || req.body.email;
        const { password } = req.body;

        // Validate login fields
        if (!rawIdentifier || !password) {
            return res.status(400).json({
                success: false,
                message: 'Email or phone number and password are required.'
            });
        }

        const identifier = String(rawIdentifier).trim();

        // Get the connected database pool
        const pool = await poolPromise;

        // Find the account and its role
        const result = await pool.request()
            .input('Identifier', sql.NVarChar(150), identifier)
            .query(`
                SELECT
                    U.UserID,
                    U.FullName,
                    U.Email,
                    U.Phone,
                    U.PasswordHash,
                    U.IsActive,
                    R.RoleName,
                    CP.CustomerID,
                    CP.City AS CustomerCity,
                    CP.Address AS CustomerAddress,
                    VP.VendorID,
                    VP.ShopName,
                    VP.City AS VendorCity,
                    VP.ShopAddress,
                    VP.PrimaryCategoryID,
                    MC.CategoryName AS PrimaryCategoryName,
                    AP.ArchitectID
                FROM dbo.Users AS U
                INNER JOIN dbo.Roles AS R
                    ON U.RoleID = R.RoleID
                LEFT JOIN dbo.CustomerProfiles CP
                    ON CP.UserID = U.UserID
                LEFT JOIN dbo.VendorProfiles VP
                    ON VP.UserID = U.UserID
                LEFT JOIN dbo.MaterialCategories MC
                    ON MC.CategoryID = VP.PrimaryCategoryID
                LEFT JOIN dbo.ArchitectProfiles AP
                    ON AP.UserID = U.UserID
                WHERE LOWER(U.Email) = LOWER(@Identifier)
                   OR U.Phone = @Identifier;
            `);

        // Check whether the account exists
        if (result.recordset.length === 0) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email/phone or password.'
            });
        }

        const user = result.recordset[0];

        // Prevent inactive accounts from logging in
        if (!user.IsActive) {
            return res.status(403).json({
                success: false,
                message: 'Your account is inactive. Please contact support.'
            });
        }

        // Verify the submitted password against its stored hash
        const passwordMatches = await argon2.verify(
            user.PasswordHash,
            password
        );

        if (!passwordMatches) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email/phone or password.'
            });
        }

        // Generate a signed authentication token
        const token = jwt.sign(
            {
                userId: user.UserID,
                role: user.RoleName
            },
            process.env.JWT_SECRET,
            {
                expiresIn: process.env.JWT_EXPIRES_IN || '1d'
            }
        );

        // Return account details without exposing the password hash
        return res.status(200).json({
            success: true,
            message: 'Login successful.',
            token,
            user: {
                userId: user.UserID,
                fullName: user.FullName,
                email: user.Email,
                phone: user.Phone,
                role: user.RoleName,
                customerId: user.CustomerID || null,
                vendorId: user.VendorID || null,
                architectId: user.ArchitectID || null,
                city: user.CustomerCity || user.VendorCity || null,
                address: user.CustomerAddress || user.ShopAddress || null,
                shopName: user.ShopName || null,
                primaryCategoryId: user.PrimaryCategoryID || null,
                primaryCategoryName: user.PrimaryCategoryName || null
            }
        });

    } catch (error) {
        console.error('Login error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Login failed. Please try again.'
        });
    }
};

// Retrieve currently authenticated user details
const getMe = async (req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('UserID', sql.Int, req.user.userId)
            .query(`
                SELECT
                    U.UserID,
                    U.FullName,
                    U.Email,
                    U.Phone,
                    U.IsActive,
                    R.RoleName,
                    CP.CustomerID,
                    CP.City AS CustomerCity,
                    CP.Address AS CustomerAddress,
                    VP.VendorID,
                    VP.ShopName,
                    VP.City AS VendorCity,
                    VP.ShopAddress,
                    VP.PrimaryCategoryID,
                    MC.CategoryName AS PrimaryCategoryName,
                    AP.ArchitectID
                FROM dbo.Users U
                INNER JOIN dbo.Roles R ON R.RoleID = U.RoleID
                LEFT JOIN dbo.CustomerProfiles CP ON CP.UserID = U.UserID
                LEFT JOIN dbo.VendorProfiles VP ON VP.UserID = U.UserID
                LEFT JOIN dbo.MaterialCategories MC ON MC.CategoryID = VP.PrimaryCategoryID
                LEFT JOIN dbo.ArchitectProfiles AP ON AP.UserID = U.UserID
                WHERE U.UserID = @UserID AND U.IsActive = 1;
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Account not found or inactive.'
            });
        }

        const u = result.recordset[0];
        return res.status(200).json({
            success: true,
            user: {
                userId: u.UserID,
                fullName: u.FullName,
                email: u.Email,
                phone: u.Phone,
                role: u.RoleName,
                customerId: u.CustomerID || null,
                vendorId: u.VendorID || null,
                architectId: u.ArchitectID || null,
                city: u.CustomerCity || u.VendorCity || null,
                address: u.CustomerAddress || u.ShopAddress || null,
                shopName: u.ShopName || null,
                primaryCategoryId: u.PrimaryCategoryID || null,
                primaryCategoryName: u.PrimaryCategoryName || null
            }
        });
    } catch (error) {
        console.error('Get me error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve user session.'
        });
    }
};

// Change password for the currently authenticated user
const changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword, confirmPassword } = req.body;

        // Validate required fields
        if (!currentPassword || !newPassword || !confirmPassword) {
            return res.status(400).json({
                success: false,
                message: 'All password fields are required.'
            });
        }

        // Validate new password length
        if (newPassword.length < 8) {
            return res.status(400).json({
                success: false,
                message: 'New password must contain at least 8 characters.'
            });
        }

        // Validate password complexity
        const passwordPattern =
            /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/;

        if (!passwordPattern.test(newPassword)) {
            return res.status(400).json({
                success: false,
                message: 'Password must contain uppercase, lowercase, a number, and a special character.'
            });
        }

        // Check password confirmation
        if (newPassword !== confirmPassword) {
            return res.status(400).json({
                success: false,
                message: 'New password and confirmation do not match.'
            });
        }

        // Prevent reusing the current password
        if (currentPassword === newPassword) {
            return res.status(400).json({
                success: false,
                message: 'New password must be different from your current password.'
            });
        }

        const userID = req.user.userId;
        const pool = await poolPromise;

        // Retrieve the authenticated user's password hash
        const result = await pool.request()
            .input('UserID', sql.Int, userID)
            .query(`
                SELECT PasswordHash
                FROM dbo.Users
                WHERE UserID = @UserID
                  AND IsActive = 1;
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Account not found or inactive.'
            });
        }

        const storedHash = result.recordset[0].PasswordHash;

        // Verify current password
        const passwordMatches = await argon2.verify(
            storedHash,
            currentPassword
        );

        if (!passwordMatches) {
            return res.status(401).json({
                success: false,
                message: 'Your current password is incorrect.'
            });
        }

        // Hash the new password
        const newPasswordHash = await argon2.hash(newPassword);

        // Update password in the database
        await pool.request()
            .input('UserID', sql.Int, userID)
            .input('PasswordHash', sql.NVarChar(255), newPasswordHash)
            .query(`
                UPDATE dbo.Users
                SET PasswordHash = @PasswordHash
                WHERE UserID = @UserID;
            `);

        return res.status(200).json({
            success: true,
            message: 'Password changed successfully.'
        });

    } catch (error) {
        console.error('Change password error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to change password. Please try again.'
        });
    }
};

const mailTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
    }
});

const isValidPassword = (password) => {
    if (typeof password !== 'string' || password.length < 8) {
        return false;
    }

    const passwordPattern =
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/;

    return passwordPattern.test(password);
};

const requestPasswordReset = async (req, res) => {
    try {
        const email = req.body.email?.trim().toLowerCase();

        if (!email) {
            return res.status(400).json({
                success: false,
                message: 'Email address is required.'
            });
        }

        const pool = await poolPromise;

        const result = await pool.request()
            .input('Email', sql.NVarChar(150), email)
            .query(`
                SELECT U.UserID, U.Email, U.FullName
                FROM dbo.Users U
                INNER JOIN dbo.Roles R ON R.RoleID = U.RoleID
                WHERE U.Email = @Email
                  AND R.RoleName = 'Customer'
                  AND U.IsActive = 1;
            `);

        // Always return the same message to avoid revealing
        // whether an email has a registered Customer account.
        const genericMessage =
            'If an active Customer account exists for this email, a password reset link will be sent.';

        if (result.recordset.length === 0) {
            return res.status(200).json({
                success: true,
                message: genericMessage
            });
        }

        const customer = result.recordset[0];

        // Generate a cryptographically secure random token.
        const resetToken = crypto.randomBytes(32).toString('hex');

        // Store only the SHA-256 hash, never the raw token.
        const tokenHash = crypto
            .createHash('sha256')
            .update(resetToken)
            .digest('hex');

        // Remove previous unused reset links for this account.
        await pool.request()
            .input('UserID', sql.Int, customer.UserID)
            .query(`
                DELETE FROM dbo.PasswordResetTokens
                WHERE UserID = @UserID
                  AND UsedAt IS NULL;
            `);

        await pool.request()
            .input('UserID', sql.Int, customer.UserID)
            .input('TokenHash', sql.NVarChar(255), tokenHash)
            .query(`
                INSERT INTO dbo.PasswordResetTokens
                    (UserID, TokenHash, ExpiresAt)
                VALUES
                    (
                        @UserID,
                        @TokenHash,
                        DATEADD(MINUTE, 30, SYSDATETIME())
                    );
            `);

        const frontendUrl =
            process.env.FRONTEND_URL || 'http://localhost:5173';

        const resetLink =
            `${frontendUrl}/customer/reset-password?token=${resetToken}`;

        await mailTransporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER,
            to: customer.Email,
            subject: 'Reset Your BuildMate Password',
            text: `Hello ${customer.FullName},

We received a request to reset your BuildMate password.

Use this link to choose a new password:
${resetLink}

This link expires in 30 minutes and can only be used once.

If you did not request this, you can ignore this email.`,
            html: `
                <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#0b1d39">
                    <h2>Reset Your BuildMate Password</h2>
                    <p>Hello ${customer.FullName},</p>
                    <p>We received a request to reset your BuildMate password.</p>
                    <p>
                        <a href="${resetLink}"
                           style="display:inline-block;background:#fbbf24;color:#0b1d39;padding:13px 24px;border-radius:30px;text-decoration:none;font-weight:bold">
                            Reset Password
                        </a>
                    </p>
                    <p>This link expires in 30 minutes and can only be used once.</p>
                    <p>If you did not request this, you can ignore this email.</p>
                    <p>BuildMate Team</p>
                </div>
            `
        });

        return res.status(200).json({
            success: true,
            message: genericMessage
        });

    } catch (error) {
        console.error('Password reset request error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to process your request. Please try again later.'
        });
    }
};


const resetPassword = async (req, res) => {
    let transaction;
    let transactionStarted = false;

    try {
        const { token, newPassword, confirmPassword } = req.body;

        // 1. Validate required fields
        if (!token || !newPassword || !confirmPassword) {
            return res.status(400).json({
                success: false,
                message: 'All fields are required.'
            });
        }

        // 2. Validate password strength
        if (!isValidPassword(newPassword)) {
            return res.status(400).json({
                success: false,
                message:
                    'Password must contain at least 8 characters, including uppercase, lowercase, a number, and a special character.'
            });
        }

        // 3. Confirm passwords match
        if (newPassword !== confirmPassword) {
            return res.status(400).json({
                success: false,
                message: 'Passwords do not match.'
            });
        }

        // 4. Hash the received reset token
        const tokenHash = crypto
            .createHash('sha256')
            .update(token)
            .digest('hex');

        // 5. Get SQL Server connection
        const pool = await poolPromise;

        // 6. Start database transaction
        transaction = new sql.Transaction(pool);
        await transaction.begin();
        transactionStarted = true;

        // 7. Find and lock a valid, unused, unexpired reset token
        const tokenResult = await new sql.Request(transaction)
            .input('TokenHash', sql.NVarChar(255), tokenHash)
            .query(`
                SELECT TOP 1
                    ResetTokenID,
                    UserID
                FROM dbo.PasswordResetTokens
                    WITH (UPDLOCK, ROWLOCK)
                WHERE TokenHash = @TokenHash
                  AND UsedAt IS NULL
                  AND ExpiresAt > SYSDATETIME();
            `);

        // 8. Reject invalid or expired tokens
        if (tokenResult.recordset.length === 0) {
            await transaction.rollback();
            transactionStarted = false;

            return res.status(400).json({
                success: false,
                message:
                    'This password reset link is invalid or has expired. Please request a new one.'
            });
        }

        const resetRecord = tokenResult.recordset[0];

        // 9. Hash the new password
        const passwordHash = await argon2.hash(newPassword);

        // 10. Update password only for an active account
        const updateResult = await new sql.Request(transaction)
            .input('UserID', sql.Int, resetRecord.UserID)
            .input('PasswordHash', sql.NVarChar(255), passwordHash)
            .query(`
                UPDATE dbo.Users
                SET PasswordHash = @PasswordHash
                WHERE UserID = @UserID
                  AND IsActive = 1;
            `);

        // 11. Verify that the password was actually updated
        const updatedRows = updateResult.rowsAffected.reduce(
            (total, count) => total + count,
            0
        );

        if (updatedRows === 0) {
            await transaction.rollback();
            transactionStarted = false;

            return res.status(400).json({
                success: false,
                message:
                    'This password reset link is invalid or has expired. Please request a new one.'
            });
        }

        // 12. Mark all outstanding reset tokens for this user as used
        await new sql.Request(transaction)
            .input('UserID', sql.Int, resetRecord.UserID)
            .query(`
                UPDATE dbo.PasswordResetTokens
                SET UsedAt = SYSDATETIME()
                WHERE UserID = @UserID
                  AND UsedAt IS NULL;
            `);

        // 13. Commit all database changes
        await transaction.commit();
        transactionStarted = false;

        // 14. Return success response
        return res.status(200).json({
            success: true,
            message:
                'Your password has been reset successfully. You can now log in.'
        });

    } catch (error) {
        // 15. Roll back incomplete database operations
        if (transactionStarted && transaction) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error(
                    'Password reset rollback error:',
                    rollbackError.message
                );
            }
        }

        console.error('Reset password error:', error.message);

        return res.status(500).json({
            success: false,
            message:
                'Unable to reset your password. Please try again.'
        });
    }
};

// Export all authentication handlers
module.exports = {
    registerCustomer: register('Customer'),
    registerVendor: register('Vendor'),
    registerArchitect: register('Architect'),
    login,
    getMe,
    changePassword,
    requestPasswordReset,
    resetPassword
};