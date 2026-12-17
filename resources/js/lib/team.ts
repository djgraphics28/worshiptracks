import { usePage } from '@inertiajs/react';
import type { Permission, SharedProps } from '@/types';

/** Whether the signed-in user's role in their current team allows `permission`. */
export function useCan(permission: Permission): boolean {
    const { team } = usePage<SharedProps>().props;
    return team?.permissions.includes(permission) ?? false;
}
