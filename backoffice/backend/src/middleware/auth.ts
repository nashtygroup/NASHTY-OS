import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

function getJwtSecret(): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'test') return 'test-only-jwt-secret-at-least-32-characters';
  throw new Error('JWT_SECRET is required');
}

// Validate JWT secret on startup
const configuredJwtSecret = process.env.JWT_SECRET;
if (!configuredJwtSecret && process.env.NODE_ENV !== 'test') {
  throw new Error('JWT_SECRET is required');
  console.warn('⚠️  WARNING: JWT_SECRET not set in environment, using default (INSECURE)');
} else if (configuredJwtSecret && configuredJwtSecret.length < 32) {
  throw new Error('SECURITY ERROR: JWT_SECRET must be at least 32 characters long');
} else if (configuredJwtSecret) {
  process.env.JWT_SECRET = configuredJwtSecret;
  console.log('✅ JWT_SECRET validated (length: ' + process.env.JWT_SECRET.length + ' characters)');
}

export interface AuthRequest extends Request {
  user?: {
    id: string;
    role: string;
    tenantId: string;
    outletId: string | null;
  };
}

export const requireAuth = (req: AuthRequest, res: Response, next: NextFunction) => {
  // SECURITY: Always require authentication in all environments
  // Use test accounts for development instead of bypassing auth
  authenticateToken(req, res, next);
};

export const requireRole = (roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role.toLowerCase())) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden',
        message: 'Akses ditolak. Peran Anda tidak memiliki izin untuk fitur ini.'
      });
    }
    next();
  };
};

/**
 * Generate JWT token for user authentication
 * @param userId - User ID
 * @param role - User role (determines token expiration)
 * @param outletId - Outlet ID
 * @returns Signed JWT token string
 * 
 * Token expiration:
 * - POS roles (cashier, chef): 12 hours
 * - Backoffice roles (manager, owner, admin): 30 minutes
 */
export const generateToken = (userId: string, role: string, outletId: string | null): string => {
  // Determine expiration based on role
  // POS Terminal (cashier, chef) gets 12 hours for longer shifts
  // Backoffice (manager, owner, admin) gets 30 minutes for security
  const isPOSRole = ['cashier', 'chef'].includes(role.toLowerCase());
  const expiresIn = isPOSRole ? '12h' : '30m';
  
  const payload = {
    userId,
    role,
    outletId,
    iat: Math.floor(Date.now() / 1000) // issued at
  };
  
  return jwt.sign(payload, getJwtSecret(), { expiresIn });
};

/**
 * Middleware to authenticate JWT token from Authorization header
 * Verifies token signature and expiration, attaches decoded user data to req.user
 * 
 * Returns:
 * - 401 Unauthorized if token is missing or invalid
 * - 403 Forbidden if token is expired
 */
export const authenticateToken = (req: AuthRequest, res: Response, next: NextFunction) => {
  // Extract token from Authorization header (format: "Bearer <token>")
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Get token after "Bearer "
  
  if (!token) {
    return res.status(401).json({ 
      success: false, 
      error: 'Unauthorized', 
      message: 'Access token is missing' 
    });
  }
  
  try {
    // Verify token signature and expiration
    const decoded = jwt.verify(token, getJwtSecret()) as {
      userId: string;
      role: string;
      outletId: string | null;
      iat: number;
      exp: number;
    };
    
    // Attach decoded user data to request object
    req.user = {
      id: decoded.userId,
      role: decoded.role,
      tenantId: 'demo-tenant', // Will be included in token payload in future
      outletId: decoded.outletId
    };
    
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return res.status(403).json({ 
        success: false, 
        error: 'Forbidden', 
        message: 'Token has expired' 
      });
    }
    
    if (error instanceof jwt.JsonWebTokenError) {
      return res.status(401).json({ 
        success: false, 
        error: 'Unauthorized', 
        message: 'Invalid token' 
      });
    }
    
    // Catch-all for other errors
    return res.status(401).json({ 
      success: false, 
      error: 'Unauthorized', 
      message: 'Token verification failed' 
    });
  }
};
