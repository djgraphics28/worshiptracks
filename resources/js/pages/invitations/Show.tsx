import { Link, router } from '@inertiajs/react';
import { ArrowRight, LoaderCircle, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { Button } from '@/components/ui';

interface Props {
    invitation: { token: string; team: string; role: string; invitedBy: string | null; open: boolean };
    signedIn: boolean;
    /** Whether the signed-in user is already in the team. */
    member: boolean;
}

export default function InvitationShow({ invitation, signedIn, member }: Props) {
    const [joining, setJoining] = useState(false);
    const join = () => {
        setJoining(true);
        router.put(`/invitations/${invitation.token}`, {}, { onFinish: () => setJoining(false) });
    };

    return (
        <AuthShell title={`Join ${invitation.team}`}>
            <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/15 text-primary-2">
                <UsersRound className="size-7" />
            </span>
            <h2 className="mt-5 font-display text-3xl font-bold tracking-tight">Join {invitation.team}</h2>
            <p className="mt-1.5 text-sm text-muted">
                {invitation.invitedBy ? `${invitation.invitedBy} invited you` : 'You are invited'} to play with{' '}
                {invitation.team} as <strong className="text-text">{invitation.role}</strong>.
            </p>

            <div className="mt-8 space-y-3">
                {member ? (
                    <>
                        <p className="text-sm text-muted">You are already in this team.</p>
                        <Button size="lg" className="w-full" onClick={join} disabled={joining}>
                            Go to {invitation.team} <ArrowRight className="size-4" />
                        </Button>
                    </>
                ) : !invitation.open ? (
                    <p className="rounded-xl border border-line bg-panel p-4 text-sm text-muted">
                        This invite link has been used or has expired. Ask
                        {invitation.invitedBy ? ` ${invitation.invitedBy}` : ' your team leader'} for a new one.
                    </p>
                ) : signedIn ? (
                    <Button size="lg" className="w-full" onClick={join} disabled={joining}>
                        {joining ? <LoaderCircle className="size-4 animate-spin" /> : null} Join {invitation.team}
                    </Button>
                ) : (
                    <>
                        <Link href={`/register?invite=${invitation.token}`} className="block">
                            <Button size="lg" className="w-full">
                                Create an account <ArrowRight className="size-4" />
                            </Button>
                        </Link>
                        <Link href="/login" className="block">
                            <Button tone="outline" size="lg" className="w-full">
                                I already have an account
                            </Button>
                        </Link>
                    </>
                )}
            </div>
        </AuthShell>
    );
}
