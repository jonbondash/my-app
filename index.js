# Production-Ready MERN Stack Task Management App

I'll provide a complete implementation for the core features of the task management app. This will include:

1. Backend API with Node.js/Express
2. Frontend with React/TypeScript
3. Database models with MongoDB
4. Authentication with JWT
5. Real-time updates with Socket.IO

## Backend Implementation

### 1. Project Setup

```bash
mkdir task-management-app
cd task-management-app
mkdir backend
cd backend
npm init -y
npm install express mongoose bcryptjs jsonwebtoken cors dotenv helmet morgan express-rate-limit express-mongo-sanitize xss-clean hpp socket.io http
npm install --save-dev typescript @types/node @types/express @types/mongoose @types/bcryptjs @types/jsonwebtoken @types/cors ts-node nodemon
```

### 2. TypeScript Configuration (`tsconfig.json`)

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "moduleResolution": "node",
    "baseUrl": ".",
    "paths": {
      "@/*": ["src/*"]
    }
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules"]
}
```

### 3. Environment Variables (`.env`)

```env
NODE_ENV=development
PORT=5000
MONGO_URI=mongodb://localhost:27017/task-management
JWT_SECRET=your_jwt_secret_here
JWT_EXPIRE=30d
JWT_COOKIE_EXPIRE=30
RATE_LIMIT=100
FILE_UPLOAD_PATH=./public/uploads
MAX_FILE_UPLOAD=10000000 # 10MB
```

### 4. Server Setup (`src/server.ts`)

```typescript
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import mongoSanitize from 'express-mongo-sanitize';
import xss from 'xss-clean';
import hpp from 'hpp';
import path from 'path';
import http from 'http';
import { Server } from 'socket.io';
import errorHandler from './middleware/error';
import authRoutes from './routes/auth';
import taskRoutes from './routes/tasks';
import commentRoutes from './routes/comments';
import fileRoutes from './routes/files';
import { socketHandler } from './socket';

// Initialize express app
const app = express();

// Create HTTP server
const server = http.createServer(app);

// Initialize Socket.IO
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

// Socket.IO connection handler
socketHandler(io);

// Body parser
app.use(express.json());

// Cookie parser
app.use(express.urlencoded({ extended: true }));

// Dev logging middleware
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Set security headers
app.use(helmet());

// Prevent NoSQL injection
app.use(mongoSanitize());

// Prevent XSS attacks
app.use(xss());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT || '100'), // limit each IP to 100 requests per windowMs
});
app.use(limiter);

// Prevent http param pollution
app.use(hpp());

// Enable CORS
app.use(cors());

// Set static folder
app.use(express.static(path.join(__dirname, 'public')));

// Mount routers
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/tasks', taskRoutes);
app.use('/api/v1/comments', commentRoutes);
app.use('/api/v1/files', fileRoutes);

// Error handler middleware
app.use(errorHandler);

// Handle unhandled promise rejections
process.on('unhandledRejection', (err: Error) => {
  console.log(`Error: ${err.message}`);
  // Close server & exit process
  server.close(() => process.exit(1));
});

export { app, server };
```

### 5. Database Connection (`src/config/db.ts`)

```typescript
import mongoose from 'mongoose';

const connectDB = async () => {
  const conn = await mongoose.connect(process.env.MONGO_URI as string, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  });

  console.log(`MongoDB Connected: ${conn.connection.host}`);
};

export default connectDB;
```

### 6. Models

#### User Model (`src/models/User.ts`)

```typescript
import mongoose, { Document, Model } from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

export interface IUser extends Document {
  name: string;
  email: string;
  password: string;
  role: 'admin' | 'member' | 'viewer';
  resetPasswordToken?: string;
  resetPasswordExpire?: Date;
  createdAt: Date;
  matchPassword: (enteredPassword: string) => Promise<boolean>;
  getSignedJwtToken: () => string;
}

const UserSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please add a name'],
  },
  email: {
    type: String,
    required: [true, 'Please add an email'],
    unique: true,
    match: [
      /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/,
      'Please add a valid email',
    ],
  },
  password: {
    type: String,
    required: [true, 'Please add a password'],
    minlength: 6,
    select: false,
  },
  role: {
    type: String,
    enum: ['admin', 'member', 'viewer'],
    default: 'member',
  },
  resetPasswordToken: String,
  resetPasswordExpire: Date,
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Encrypt password using bcrypt
UserSchema.pre<IUser>('save', async function (next) {
  if (!this.isModified('password')) {
    next();
  }

  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Sign JWT and return
UserSchema.methods.getSignedJwtToken = function (): string {
  return jwt.sign({ id: this._id }, process.env.JWT_SECRET as string, {
    expiresIn: process.env.JWT_EXPIRE,
  });
};

// Match user entered password to hashed password in database
UserSchema.methods.matchPassword = async function (
  enteredPassword: string
): Promise<boolean> {
  return await bcrypt.compare(enteredPassword, this.password);
};

const User: Model<IUser> = mongoose.model<IUser>('User', UserSchema);

export default User;
```

#### Task Model (`src/models/Task.ts`)

```typescript
import mongoose, { Document, Model, Types } from 'mongoose';

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH';

export interface ITask extends Document {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate?: Date;
  assignees: Types.ObjectId[];
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const TaskSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Please add a title'],
    trim: true,
    maxlength: [100, 'Title cannot be more than 100 characters'],
  },
  description: {
    type: String,
    required: [true, 'Please add a description'],
  },
  status: {
    type: String,
    enum: ['TODO', 'IN_PROGRESS', 'DONE'],
    default: 'TODO',
  },
  priority: {
    type: String,
    enum: ['LOW', 'MEDIUM', 'HIGH'],
    default: 'MEDIUM',
  },
  dueDate: {
    type: Date,
  },
  assignees: [
    {
      type: mongoose.Schema.ObjectId,
      ref: 'User',
    },
  ],
  createdBy: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

// Update the updatedAt field before saving
TaskSchema.pre<ITask>('save', function (next) {
  this.updatedAt = new Date();
  next();
});

const Task: Model<ITask> = mongoose.model<ITask>('Task', TaskSchema);

export default Task;
```

#### Comment Model (`src/models/Comment.ts`)

```typescript
import mongoose, { Document, Model, Types } from 'mongoose';

export interface IComment extends Document {
  task: Types.ObjectId;
  user: Types.ObjectId;
  content: string;
  mentions: Types.ObjectId[];
  createdAt: Date;
}

const CommentSchema = new mongoose.Schema({
  task: {
    type: mongoose.Schema.ObjectId,
    ref: 'Task',
    required: true,
  },
  user: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true,
  },
  content: {
    type: String,
    required: [true, 'Please add some content'],
  },
  mentions: [
    {
      type: mongoose.Schema.ObjectId,
      ref: 'User',
    },
  ],
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const Comment: Model<IComment> = mongoose.model<IComment>(
  'Comment',
  CommentSchema
);

export default Comment;
```

#### File Model (`src/models/File.ts`)

```typescript
import mongoose, { Document, Model, Types } from 'mongoose';

export interface IFile extends Document {
  task: Types.ObjectId;
  user: Types.ObjectId;
  name: string;
  path: string;
  size: number;
  mimeType: string;
  createdAt: Date;
}

const FileSchema = new mongoose.Schema({
  task: {
    type: mongoose.Schema.ObjectId,
    ref: 'Task',
    required: true,
  },
  user: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true,
  },
  name: {
    type: String,
    required: [true, 'Please add a file name'],
  },
  path: {
    type: String,
    required: [true, 'Please add a file path'],
  },
  size: {
    type: Number,
    required: [true, 'Please add a file size'],
  },
  mimeType: {
    type: String,
    required: [true, 'Please add a mime type'],
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const File: Model<IFile> = mongoose.model<IFile>('File', FileSchema);

export default File;
```

### 7. Middleware

#### Auth Middleware (`src/middleware/auth.ts`)

```typescript
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import User, { IUser } from '../models/User';
import ErrorResponse from '../utils/errorResponse';
import asyncHandler from './async';

// Extend the Request interface to include user
declare global {
  namespace Express {
    interface Request {
      user?: IUser;
    }
  }
}

// Protect routes
export const protect = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    let token;

    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith('Bearer')
    ) {
      // Set token from Bearer token in header
      token = req.headers.authorization.split(' ')[1];
    }

    // Make sure token exists
    if (!token) {
      return next(new ErrorResponse('Not authorized to access this route', 401));
    }

    try {
      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET as string) as {
        id: string;
      };

      req.user = await User.findById(decoded.id);

      next();
    } catch (err) {
      return next(new ErrorResponse('Not authorized to access this route', 401));
    }
  }
);

// Grant access to specific roles
export const authorize = (...roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!roles.includes(req.user?.role as string)) {
      return next(
        new ErrorResponse(
          `User role ${req.user?.role} is not authorized to access this route`,
          403
        )
      );
    }
    next();
  };
};
```

#### Error Middleware (`src/middleware/error.ts`)

```typescript
import { Request, Response, NextFunction } from 'express';
import ErrorResponse from '../utils/errorResponse';

const errorHandler = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  let error = { ...err };
  error.message = err.message;

  // Log to console for dev
  console.log(err.stack.red);

  // Mongoose bad ObjectId
  if (err.name === 'CastError') {
    const message = `Resource not found with id of ${err.value}`;
    error = new ErrorResponse(message, 404);
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    const message = 'Duplicate field value entered';
    error = new ErrorResponse(message, 400);
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const message = Object.values(err.errors).map((val: any) => val.message);
    error = new ErrorResponse(message.join(', '), 400);
  }

  res.status(error.statusCode || 500).json({
    success: false,
    error: error.message || 'Server Error',
  });
};

export default errorHandler;
```

### 8. Controllers

#### Auth Controller (`src/controllers/auth.ts`)

```typescript
import { Request, Response, NextFunction } from 'express';
import asyncHandler from '../middleware/async';
import ErrorResponse from '../utils/errorResponse';
import User from '../models/User';

// @desc    Register user
// @route   POST /api/v1/auth/register
// @access  Public
export const register = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const { name, email, password, role } = req.body;

    // Create user
    const user = await User.create({
      name,
      email,
      password,
      role,
    });

    sendTokenResponse(user, 200, res);
  }
);

// @desc    Login user
// @route   POST /api/v1/auth/login
// @access  Public
export const login = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const { email, password } = req.body;

    // Validate email & password
    if (!email || !password) {
      return next(new ErrorResponse('Please provide an email and password', 400));
    }

    // Check for user
    const user = await User.findOne({ email }).select('+password');

    if (!user) {
      return next(new ErrorResponse('Invalid credentials', 401));
    }

    // Check if password matches
    const isMatch = await user.matchPassword(password);

    if (!isMatch) {
      return next(new ErrorResponse('Invalid credentials', 401));
    }

    sendTokenResponse(user, 200, res);
  }
);

// @desc    Get current logged in user
// @route   GET /api/v1/auth/me
// @access  Private
export const getMe = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const user = await User.findById(req.user?.id);

    res.status(200).json({
      success: true,
      data: user,
    });
  }
);

// Get token from model, create cookie and send response
const sendTokenResponse = (user: any, statusCode: number, res: Response) => {
  // Create token
  const token = user.getSignedJwtToken();

  const options = {
    expires: new Date(
      Date.now() + parseInt(process.env.JWT_COOKIE_EXPIRE as string) * 24 * 60 * 60 * 1000
    ),
    httpOnly: true,
  };

  if (process.env.NODE_ENV === 'production') {
    options.secure = true;
  }

  res.status(statusCode).cookie('token', token, options).json({
    success: true,
    token,
  });
};
```

#### Task Controller (`src/controllers/tasks.ts`)

```typescript
import { Request, Response, NextFunction } from 'express';
import asyncHandler from '../middleware/async';
import ErrorResponse from '../utils/errorResponse';
import Task from '../models/Task';
import { io } from '../server';

// @desc    Get all tasks
// @route   GET /api/v1/tasks
// @access  Private
export const getTasks = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const tasks = await Task.find({
      $or: [
        { createdBy: req.user?.id },
        { assignees: req.user?.id },
      ],
    }).populate('assignees', 'name email');

    res.status(200).json({
      success: true,
      count: tasks.length,
      data: tasks,
    });
  }
);

// @desc    Get single task
// @route   GET /api/v1/tasks/:id
// @access  Private
export const getTask = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const task = await Task.findById(req.params.id).populate(
      'assignees',
      'name email'
    );

    if (!task) {
      return next(
        new ErrorResponse(`Task not found with id of ${req.params.id}`, 404)
      );
    }

    // Check if user has access to this task
    if (
      task.createdBy.toString() !== req.user?.id &&
      !task.assignees.some(
        (assignee) => assignee.toString() === req.user?.id
      ) &&
      req.user?.role !== 'admin'
    ) {
      return next(
        new ErrorResponse(
          `User ${req.user?.id} is not authorized to access this task`,
          401
        )
      );
    }

    res.status(200).json({
      success: true,
      data: task,
    });
  }
);

// @desc    Create task
// @route   POST /api/v1/tasks
// @access  Private
export const createTask = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    // Add user to req.body
    req.body.createdBy = req.user?.id;

    const task = await Task.create(req.body);

    // Emit real-time event
    io.emit('task:created', task);

    res.status(201).json({
      success: true,
      data: task,
    });
  }
);

// @desc    Update task
// @route   PUT /api/v1/tasks/:id
// @access  Private
export const updateTask = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    let task = await Task.findById(req.params.id);

    if (!task) {
      return next(
        new ErrorResponse(`Task not found with id of ${req.params.id}`, 404)
      );
    }

    // Check if user is task owner or admin
    if (
      task.createdBy.toString() !== req.user?.id &&
      req.user?.role !== 'admin'
    ) {
      return next(
        new ErrorResponse(
          `User ${req.user?.id} is not authorized to update this task`,
          401
        )
      );
    }

    task = await Task.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });

    // Emit real-time event
    io.emit('task:updated', task);

    res.status(200).json({
      success: true,
      data: task,
    });
  }
);

// @desc    Delete task
// @route   DELETE /api/v1/tasks/:id
// @access  Private
export const deleteTask = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const task = await Task.findById(req.params.id);

    if (!task) {
      return next(
        new ErrorResponse(`Task not found with id of ${req.params.id}`, 404)
      );
    }

    // Check if user is task owner or admin
    if (
      task.createdBy.toString() !== req.user?.id &&
      req.user?.role !== 'admin'
    ) {
      return next(
        new ErrorResponse(
          `User ${req.user?.id} is not authorized to delete this task`,
          401
        )
      );
    }

    await task.remove();

    // Emit real-time event
    io.emit('task:deleted', { id: req.params.id });

    res.status(200).json({
      success: true,
      data: {},
    });
  }
);
```

#### Comment Controller (`src/controllers/comments.ts`)

```typescript
import { Request, Response, NextFunction } from 'express';
import asyncHandler from '../middleware/async';
import ErrorResponse from '../utils/errorResponse';
import Comment from '../models/Comment';
import Task from '../models/Task';
import { io } from '../server';

// @desc    Get comments for a task
// @route   GET /api/v1/tasks/:taskId/comments
// @access  Private
export const getComments = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const task = await Task.findById(req.params.taskId);

    if (!task) {
      return next(
        new ErrorResponse(`Task not found with id of ${req.params.taskId}`, 404)
      );
    }

    // Check if user has access to this task
    if (
      task.createdBy.toString() !== req.user?.id &&
      !task.assignees.some(
        (assignee) => assignee.toString() === req.user?.id
      ) &&
      req.user?.role !== 'admin'
    ) {
      return next(
        new ErrorResponse(
          `User ${req.user?.id} is not authorized to access this task`,
          401
        )
      );
    }

    const comments = await Comment.find({ task: req.params.taskId })
      .populate('user', 'name email')
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: comments.length,
      data: comments,
    });
  }
);

// @desc    Add comment to task
// @route   POST /api/v1/tasks/:taskId/comments
// @access  Private
export const addComment = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const task = await Task.findById(req.params.taskId);

    if (!task) {
      return next(
        new ErrorResponse(`Task not found with id of ${req.params.taskId}`, 404)
      );
    }

    // Check if user has access to this task
    if (
      task.createdBy.toString() !== req.user?.id &&
      !task.assignees.some(
        (assignee) => assignee.toString() === req.user?.id
      ) &&
      req.user?.role !== 'admin'
    ) {
      return next(
        new ErrorResponse(
          `User ${req.user?.id} is not authorized to comment on this task`,
          401
        )
      );
    }

    req.body.task = req.params.taskId;
    req.body.user = req.user?.id;

    const comment = await Comment.create(req.body);

    // Populate user data
    const populatedComment = await Comment.findById(comment._id).populate(
      'user',
      'name email'
    );

    // Emit real-time event
    io.emit('comment:added', populatedComment);

    res.status(201).json({
      success: true,
      data: populatedComment,
    });
  }
);
```

#### File Controller (`src/controllers/files.ts`)

```typescript
import { Request, Response, NextFunction } from 'express';
import asyncHandler from '../middleware/async';
import ErrorResponse from '../utils/errorResponse';
import File from '../models/File';
import Task from '../models/Task';
import path from 'path';
import fs from 'fs';

// @desc    Upload file to task
// @route   POST /api/v1/tasks/:taskId/files
// @access  Private
export const uploadFile = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    if (!req.files || !req.files.file) {
      return next(new ErrorResponse('Please upload a file', 400));
    }

    const task = await Task.findById(req.params.taskId);

    if (!task) {
      return next(
        new ErrorResponse(`Task not found with id of ${req.params.taskId}`, 404)
      );
    }

    // Check if user has access to this task
    if (
      task.createdBy.toString() !== req.user?.id &&
      !task.assignees.some(
        (assignee) => assignee.toString() === req.user?.id
      ) &&
      req.user?.role !== 'admin'
    ) {
      return next(
        new ErrorResponse(
          `User ${req.user?.id} is not authorized to upload files to this task`,
          401
        )
      );
    }

    const file = req.files.file as any;

    // Make sure the file is an image or document
    if (
      !file.mimetype.startsWith('image') &&
      !file.mimetype.startsWith('application/pdf') &&
      !file.mimetype.startsWith('application/msword') &&
      !file.mimetype.startsWith(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ) &&
      !file.mimetype.startsWith('application/vnd.ms-excel') &&
      !file.mimetype.startsWith(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      )
    ) {
      return next(
        new ErrorResponse('Please upload an image or document file', 400)
      );
    }

    // Check file size
    if (file.size > parseInt(process.env.MAX_FILE_UPLOAD as string)) {
      return next(
        new ErrorResponse(
          `Please upload a file less than ${process.env.MAX_FILE_UPLOAD} bytes`,
          400
        )
      );
    }

    // Create custom filename
    const fileName = `${task._id}_${Date.now()}${path.parse(file.name).ext}`;

    // Create upload path
    const uploadPath = path.join(
      process.env.FILE_UPLOAD_PATH as string,
      fileName
    );

    // Move file
    file.mv(uploadPath, async (err: Error) => {
      if (err) {
        console.error(err);
        return next(new ErrorResponse('Problem with file upload', 500));
      }

      // Create file record in database
      const dbFile = await File.create({
        task: req.params.taskId,
        user: req.user?.id,
        name: file.name,
        path: fileName,
        size: file.size,
        mimeType: file.mimetype,
      });

      res.status(200).json({
        success: true,
        data: dbFile,
      });
    });
  }
);

// @desc    Get file
// @route   GET /api/v1/files/:id
// @access  Private
export const getFile = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const file = await File.findById(req.params.id).populate('task', 'createdBy assignees');

    if (!file) {
      return next(
        new ErrorResponse(`File not found with id of ${req.params.id}`, 404)
      );
    }

    // Check if user has access to this file's task
    const task = file.task as any;
    if (
      task.createdBy.toString() !== req.user?.id &&
      !task.assignees.some(
        (assignee: any) => assignee.toString() === req.user?.id
      ) &&
      req.user?.role !== 'admin'
    ) {
      return next(
        new ErrorResponse(
          `User ${req.user?.id} is not authorized to access this file`,
          401
        )
      );
    }

    // Check if file exists
    const filePath = path.join(process.env.FILE_UPLOAD_PATH as string, file.path);
    if (!fs.existsSync(filePath)) {
      return next(new ErrorResponse('File not found', 404));
    }

    // Send file
    res.sendFile(filePath, { root: '.' });
  }
);
```

### 9. Routes

#### Auth Routes (`src/routes/auth.ts`)

```typescript
import express from 'express';
import {
  register,
  login,
  getMe,
} from '../controllers/auth';
import { protect } from '../middleware/auth';

const router = express.Router();

router.post('/register', register);
router.post('/login', login);
router.get('/me', protect, getMe);

export default router;
```

#### Task Routes (`src/routes/tasks.ts`)

```typescript
import express from 'express';
import {
  getTasks,
  getTask,
  createTask,
  updateTask,
  deleteTask,
} from '../controllers/tasks';
import { protect, authorize } from '../middleware/auth';

const router = express.Router();

router
  .route('/')
  .get(protect, getTasks)
  .post(protect, authorize('admin', 'member'), createTask);

router
  .route('/:id')
  .get(protect, getTask)
  .put(protect, authorize('admin', 'member'), updateTask)
  .delete(protect, authorize('admin', 'member'), deleteTask);

export default router;
```

#### Comment Routes (`src/routes/comments.ts`)

```typescript
import express from 'express';
import {
  getComments,
  addComment,
} from '../controllers/comments';
import { protect } from '../middleware/auth';

const router = express.Router({ mergeParams: true });

router
  .route('/')
  .get(protect, getComments)
  .post(protect, addComment);

export default router;
```

#### File Routes (`src/routes/files.ts`)

```typescript
import express from 'express';
import {
  uploadFile,
  getFile,
} from '../controllers/files';
import { protect } from '../middleware/auth';

const router = express.Router({ mergeParams: true });

router
  .route('/')
  .post(protect, uploadFile);

router
  .route('/:id')
  .get(protect, getFile);

export default router;
```

### 10. Socket.IO Handler (`src/socket.ts`)

```typescript
import { Server } from 'socket.io';
import { ITask } from './models/Task';
import { IComment } from './models/Comment';

export const socketHandler = (io: Server) => {
  io.on('connection', (socket) => {
    console.log('New client connected');

    socket.on('disconnect', () => {
      console.log('Client disconnected');
    });
  });
};

// Export io instance for emitting events from controllers
export let io: Server;

export const initSocket = (server: Server) => {
  io = new Server(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
  });

  socketHandler(io);
};
```

### 11. Error Response Utility (`src/utils/errorResponse.ts`)

```typescript
class ErrorResponse extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

export default ErrorResponse;
```

### 12. Main Application Entry (`src/index.ts`)

```typescript
import { app, server } from './server';
import connectDB from './config/db';

// Connect to database
connectDB();

// Start server
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
});
```

## Frontend Implementation

### 1. Project Setup

```bash
cd ..
npx create-react-app frontend --template typescript
cd frontend
npm install axios react-router-dom @types/react-router-dom socket.io-client react-query @tanstack/react-query formik yup @mui/material @mui/icons-material @emotion/react @emotion/styled date-fns @date-io/date-fns @mui/lab @mui/x-date-pickers notistack
```

### 2. Environment Variables (`.env`)

```env
REACT_APP_API_URL=http://localhost:5000/api/v1
REACT_APP_SOCKET_URL=http://localhost:5000
```

### 3. API Service (`src/services/api.ts`)

```typescript
import axios from 'axios';
import { getToken } from '../utils/auth';

const api = axios.create({
  baseURL: process.env.REACT_APP_API_URL,
});

// Request interceptor
api.interceptors.request.use(
  (config) => {
    const token = getToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

export default api;
```

### 4. Auth Service (`src/services/auth.ts`)

```typescript
import api from './api';
import { setToken, removeToken } from '../utils/auth';

export interface RegisterData {
  name: string;
  email: string;
  password: string;
  role?: 'admin' | 'member' | 'viewer';
}

export interface LoginData {
  email: string;
  password: string;
}

export const register = async (data: RegisterData) => {
  const response = await api.post('/auth/register', data);
  if (response.data.token) {
    setToken(response.data.token);
  }
  return response.data;
};

export const login = async (data: LoginData) => {
  const response = await api.post('/auth/login', data);
  if (response.data.token) {
    setToken(response.data.token);
  }
  return response.data;
};

export const logout = () => {
  removeToken();
};

export const getMe = async () => {
  const response = await api.get('/auth/me');
  return response.data;
};
```

### 5. Task Service (`src/services/tasks.ts`)

```typescript
import api from './api';
import { ITask, TaskStatus, TaskPriority } from '../types';

export interface TaskData {
  title: string;
  description: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: Date;
  assignees?: string[];
}

export const getTasks = async (): Promise<ITask[]> => {
  const response = await api.get('/tasks');
  return response.data.data;
};

export const getTask = async (id: string): Promise<ITask> => {
  const response = await api.get(`/tasks/${id}`);
  return response.data.data;
};

export const createTask = async (data: TaskData): Promise<ITask> => {
  const response = await api.post('/tasks