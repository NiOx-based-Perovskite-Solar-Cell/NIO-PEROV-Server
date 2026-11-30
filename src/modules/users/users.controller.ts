// users.controller.ts
import {
  Controller,
  Get,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { UsersService } from './users.service';
import { SearchUserSysDto, UpdateUserDto } from './dto/users.dto';
import { Access } from '../../common/decorators/access.decorator';
import type { JwtPayload } from '../../common/interface/payload.interface';

// user_id ของคนที่เรียก (จาก JWT ที่ AuthMiddleware ตรวจแล้ว)
const currentUserId = (req: Request): string | null => {
  const user = (req as Request & { user?: JwtPayload }).user;
  return user && 'user_id' in user ? String(user.user_id) : null;
};

@ApiTags('Users')
@ApiBearerAuth('access-token')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  /**
   * Search users with filters
   */
  @Get()
  @Access('users', 'read')
  @ApiOperation({ summary: 'Search users with filters and pagination' })
  @ApiResponse({ status: 200, description: 'Users retrieved successfully' })
  @ApiResponse({ status: 400, description: 'No search parameters provided' })
  async search(@Query() dto: SearchUserSysDto) {
    const data = await this.usersService.search(dto);
    return data;
  }

  /**
   * Get user by ID
   */
  @Get(':id')
  @Access('users', 'read')
  @ApiOperation({ summary: 'Get user by ID' })
  @ApiResponse({ status: 200, description: 'User found' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async findById(@Param('id') id: string) {
    const data = await this.usersService.findById(id);
    return data;
  }

  /**
   * Update a user by ID
   */
  @Put(':id')
  @Access('users', 'update')
  @ApiOperation({ summary: 'Update user by ID' })
  @ApiResponse({ status: 200, description: 'User updated successfully' })
  @ApiResponse({ status: 404, description: 'User not found' })
  @ApiResponse({ status: 409, description: 'Email already in use' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @Req() req: Request,
  ) {
    const data = await this.usersService.update(id, dto, currentUserId(req));
    return data;
  }

  /**
   * Delete a user by ID
   */
  @Delete(':id')
  @Access('users', 'delete')
  @ApiOperation({ summary: 'Delete user by ID' })
  @ApiResponse({ status: 200, description: 'User deleted successfully' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async delete(@Param('id') id: string) {
    const data = await this.usersService.delete(id);
    return data;
  }
}
