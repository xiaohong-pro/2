package com.campus.circle.moderation.infrastructure.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.AppealOrderPO;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;
import java.util.List;

/** appeal_order 表 Mapper。 */
public interface AppealOrderMapper extends BaseMapper<AppealOrderPO> {

    String SEARCH_WHERE = " FROM appeal_order WHERE 1=1"
            + "<if test=\"status != null\"> AND status = #{status}</if>"
            + "<if test=\"overdue\"> AND status IN ('SUBMITTED','SUPPLEMENT_REQUIRED','REVIEWING')"
            + " AND submit_time &lt;= #{overdueCutoff}</if>";

    @Select("<script>SELECT *" + SEARCH_WHERE
            + " ORDER BY submit_time ASC, appeal_id ASC LIMIT #{limit} OFFSET #{offset}</script>")
    List<AppealOrderPO> search(@Param("status") String status,
                               @Param("overdue") boolean overdue,
                               @Param("overdueCutoff") LocalDateTime overdueCutoff,
                               @Param("offset") int offset,
                               @Param("limit") int limit);

    @Select("<script>SELECT COUNT(*)" + SEARCH_WHERE + "</script>")
    long countSearch(@Param("status") String status,
                     @Param("overdue") boolean overdue,
                     @Param("overdueCutoff") LocalDateTime overdueCutoff);

    @Select("SELECT * FROM appeal_order WHERE post_id = #{postId} AND original_record_id = #{recordId}")
    AppealOrderPO selectByPostAndRecord(@Param("postId") Long postId, @Param("recordId") Long recordId);

    @Select("SELECT * FROM appeal_order WHERE status IN ('SUBMITTED','SUPPLEMENT_REQUIRED','REVIEWING')"
            + " AND overdue_flagged = FALSE AND submit_time <= #{cutoff} ORDER BY submit_time ASC")
    List<AppealOrderPO> selectOverdueUnflagged(@Param("cutoff") LocalDateTime cutoff);

    @Update("UPDATE appeal_order SET status = #{p.status}, handler_id = #{p.handlerId},"
            + " supplement_note = #{p.supplementNote}, law_basis = #{p.lawBasis} WHERE appeal_id = #{p.appealId}")
    int updateState(@Param("p") AppealOrderPO po);

    @Update("UPDATE appeal_order SET overdue_flagged = TRUE WHERE appeal_id = #{appealId}")
    int markOverdueFlagged(@Param("appealId") Long appealId);
}
