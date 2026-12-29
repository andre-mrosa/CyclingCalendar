// Called only after an authenticated deletion request is being processed.
// No bulk maintenance runs here.
export async function eraseAccountActivity(db, userId) {
    if (typeof userId !== 'string' || !/^user_[A-Za-z0-9]+$/.test(userId)) throw new Error('Invalid user ID');
    await db.$transaction(async tx => {
        await tx.favoriteAlert.deleteMany({ where: { userId } });
        await tx.favoriteEditionPreference.deleteMany({ where: { userId } });
        await tx.favoritePushSubscription.deleteMany({ where: { userId } });
        await tx.searchAlert.deleteMany({where:{userId}});
        await tx.savedSearch.deleteMany({where:{userId}});
        await tx.eventParticipation.deleteMany({where:{userId}});
        await tx.seasonWeekend.deleteMany({where:{userId}});
        await tx.favoriteChangePreference.deleteMany({where:{userId}});
        await tx.organizerSubmission.deleteMany({where:{userId,status:{not:'APPROVED'}}});
        await tx.organizerSubmission.updateMany({where:{userId},data:{userId:null,userEmail:null,organizerName:null,reviewNote:null}});
        // Deleting sessions also deletes their events through the database FK.
        await tx.analyticsSession.deleteMany({ where: { userId } });
        await tx.systemLog.deleteMany({ where: { userId } });
        // Keep the request status/date, without its free-text reason or contact details.
        await tx.accountDeletionRequest.updateMany({
            where: { userId },
            data: { status: 'PROCESSED', userEmail: 'removido', userName: null, reason: null },
        });
    });
}
