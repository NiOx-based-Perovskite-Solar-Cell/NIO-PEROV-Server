// roles.controller.ts
import { Controller, Get } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { Access } from '../../common/decorators/access.decorator';
import { UsersService } from './users.service';

@ApiTags('Roles')
@ApiBearerAuth('access-token')
@Controller('roles')
export class RolesController {
  constructor(private readonly usersService: UsersService) {}

  /**
   * All roles with their permissions and how many users have each role
   */
  @Get()
  @Access('users', 'read')
  @ApiOperation({ summary: 'List roles with user counts' })
  @ApiResponse({ status: 200, description: 'Roles retrieved successfully' })
  async findAll() {
    return this.usersService.findRoles();
  }
}
