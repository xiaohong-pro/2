package com.campus.circle.moderation.infrastructure.persistence.mapper;

import com.campus.circle.moderation.infrastructure.persistence.po.PostPO;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** post 表 Mapper（联合主键，全部自定义 SQL）。 */
public interface PostMapper {

    @Select("SELECT * FROM post WHERE post_id = #{postId} AND content_version = #{contentVersion}")
    PostPO selectOne(@Param("postId") Long postId, @Param("contentVersion") int contentVersion);

    @Insert("INSERT INTO post (post_id, content_version, author_id, content_type, content, publish_time, visible)"
            + " VALUES (#{postId}, #{contentVersion}, #{authorId}, #{contentType}, #{content}, #{publishTime}, #{visible})")
    int insert(PostPO po);

    @Update("UPDATE post SET visible = #{visible} WHERE post_id = #{postId} AND content_version = #{contentVersion}")
    int updateVisibility(@Param("postId") Long postId, @Param("contentVersion") int contentVersion,
                         @Param("visible") boolean visible);
}
